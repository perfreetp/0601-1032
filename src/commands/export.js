const path = require('path');
const fs = require('fs-extra');
const sharp = require('sharp');
const logger = require('../utils/logger');
const configManager = require('../utils/config');
const fileUtils = require('../utils/file');
const imageUtils = require('../utils/image');
const { COVER_SIZES } = require('../constants');

async function exportCmd(options = {}) {
  logger.title('导出封面');

  const config = configManager.get();
  const projectRoot = configManager.getProjectRoot();

  const sourcePath = options.source
    ? path.resolve(options.source)
    : configManager.resolvePath('covers', 'draft');

  if (!await fs.pathExists(sourcePath)) {
    logger.error(`源目录不存在: ${sourcePath}`);
    logger.info('请先运行 cover layout 生成封面，或指定 --source 参数');
    return;
  }

  const exportTypes = options.formats
    ? options.formats.split(',')
    : ['all'];

  const useSubdirs = options['separate-dirs'] !== false;

  const spinner = logger.progress('正在导出封面...');

  try {
    const results = await exportCovers(sourcePath, projectRoot, exportTypes, options, useSubdirs);
    spinner.succeed('导出完成');

    displayExportSummary(results, projectRoot);
    await saveExportManifest(results, projectRoot);

    return results;
  } catch (error) {
    spinner.fail('导出失败');
    logger.error(error.message);
    throw error;
  }
}

async function exportCovers(sourcePath, projectRoot, exportTypes, options, useSubdirs) {
  const results = {
    covers: [],
    summary: {
      totalCovers: 0,
      totalExports: 0,
      successCount: 0,
      failedCount: 0,
      byType: {},
    },
  };

  const sourceFiles = await findSourceImages(sourcePath);
  
  if (sourceFiles.length === 0) {
    logger.warn('未找到可导出的封面文件');
    return results;
  }

  results.summary.totalCovers = sourceFiles.length;

  const exportSizes = getExportSizes(exportTypes);

  for (const sourceFile of sourceFiles) {
    const baseName = path.basename(sourceFile, path.extname(sourceFile));
    const coverResult = {
      name: baseName,
      source: path.relative(projectRoot, sourceFile),
      exports: {},
      status: {
        digital: false,
        social: false,
        print: false,
        web: false,
      },
      successCount: 0,
      failedCount: 0,
    };

    for (const [sizeKey, sizeConfig] of Object.entries(exportSizes)) {
      try {
        const outputPath = getOutputPath(sizeKey, baseName, projectRoot, sizeConfig, useSubdirs);
        await fs.ensureDir(path.dirname(outputPath));

        const exportOptions = {
          quality: parseInt(options.quality) || 85,
          format: options.format || 'jpeg',
        };

        if (sizeKey === 'print_proof' && sizeConfig.bleed) {
          await exportWithBleed(sourceFile, outputPath, sizeConfig, exportOptions);
        } else if (sizeKey === 'social_square' || sizeKey === 'social_story') {
          await exportSocialImage(sourceFile, outputPath, sizeConfig, exportOptions);
        } else {
          await imageUtils.resizeImage(
            sourceFile,
            outputPath,
            sizeConfig.width,
            sizeConfig.height,
            { fit: 'cover', ...exportOptions }
          );
        }

        const stats = await fs.stat(outputPath);
        const relativePath = path.relative(projectRoot, outputPath);
        
        coverResult.exports[sizeKey] = {
          success: true,
          name: sizeConfig.name,
          size: `${sizeConfig.width}x${sizeConfig.height}`,
          fileSize: fileUtils.formatFileSize(stats.size),
          dpi: sizeConfig.dpi,
          path: relativePath,
        };

        coverResult.successCount++;
        results.summary.successCount++;
        results.summary.totalExports++;

        if (!results.summary.byType[sizeKey]) {
          results.summary.byType[sizeKey] = { success: 0, failed: 0, total: 0 };
        }
        results.summary.byType[sizeKey].success++;
        results.summary.byType[sizeKey].total++;

      } catch (error) {
        coverResult.exports[sizeKey] = {
          success: false,
          name: sizeConfig.name,
          error: error.message,
        };
        coverResult.failedCount++;
        results.summary.failedCount++;
        results.summary.totalExports++;

        if (!results.summary.byType[sizeKey]) {
          results.summary.byType[sizeKey] = { success: 0, failed: 0, total: 0 };
        }
        results.summary.byType[sizeKey].failed++;
        results.summary.byType[sizeKey].total++;
      }
    }

    coverResult.status.digital = coverResult.exports.digital?.success || coverResult.exports.digital?.success === false 
      ? coverResult.exports.digital.success 
      : (coverResult.exports.digital ? coverResult.exports.digital.success : false);
    coverResult.status.social = (coverResult.exports.social_square?.success && coverResult.exports.social_story?.success) || 
      (coverResult.exports.social_square?.success || coverResult.exports.social_story?.success || false);
    coverResult.status.print = coverResult.exports.print_proof?.success || false;
    coverResult.status.web = coverResult.exports.web?.success || coverResult.exports.thumbnail?.success || false;

    results.covers.push(coverResult);
  }

  return results;
}

async function findSourceImages(sourcePath) {
  const stat = await fs.stat(sourcePath);
  
  if (stat.isFile()) {
    return imageUtils.isImageFile(sourcePath) ? [sourcePath] : [];
  }
  
  const files = await fileUtils.listFiles(sourcePath, {
    extensions: ['.jpg', '.jpeg', '.png', '.webp'],
    recursive: false,
  });
  
  return files;
}

function getExportSizes(exportTypes) {
  if (exportTypes.includes('all')) {
    return COVER_SIZES;
  }

  const sizes = {};
  exportTypes.forEach(type => {
    type = type.trim();
    if (COVER_SIZES[type]) {
      sizes[type] = COVER_SIZES[type];
    }
  });

  return sizes;
}

function getOutputPath(sizeKey, baseName, projectRoot, sizeConfig, useSubdirs) {
  let subDir = '';
  
  switch (sizeKey) {
    case 'social_square':
    case 'social_story':
      subDir = 'export/social';
      break;
    case 'print_proof':
      subDir = 'export/print';
      break;
    case 'web':
    case 'thumbnail':
      subDir = 'export/web';
      break;
    case 'digital':
      subDir = 'export/digital';
      break;
    default:
      subDir = 'export';
  }

  if (useSubdirs) {
    subDir = path.join(subDir, baseName);
  }

  const fileName = `${baseName}-${sizeKey}.jpg`;
  return path.join(projectRoot, subDir, fileName);
}

async function exportWithBleed(sourceFile, outputPath, sizeConfig, options) {
  const { width, height, bleed } = sizeConfig;
  const totalWidth = width + bleed * 2;
  const totalHeight = height + bleed * 2;

  const buffer = await fs.readFile(sourceFile);
  
  await sharp(buffer)
    .resize(width, height, { fit: 'cover' })
    .extend({
      top: bleed,
      bottom: bleed,
      left: bleed,
      right: bleed,
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    })
    .resize(totalWidth, totalHeight, { fit: 'contain', background: 'white' })
    .jpeg({ quality: parseInt(options.quality) || 90 })
    .toFile(outputPath);
}

async function exportSocialImage(sourceFile, outputPath, sizeConfig, options) {
  const { width, height } = sizeConfig;
  
  const buffer = await fs.readFile(sourceFile);
  
  await sharp(buffer)
    .resize(width, height, {
      fit: 'cover',
      position: 'center',
    })
    .jpeg({ quality: parseInt(options.quality) || 85 })
    .toFile(outputPath);
}

function displayExportSummary(results, projectRoot) {
  logger.section('导出结果概览');

  logger.info(`封面总数: ${results.summary.totalCovers}`);
  logger.info(`导出文件总数: ${results.summary.totalExports}`);
  logger.success(`成功: ${results.summary.successCount}`);
  
  if (results.summary.failedCount > 0) {
    logger.error(`失败: ${results.summary.failedCount}`);
  }

  logger.section('各类型导出统计');

  const Table = require('cli-table3');
  const typeTable = new Table({
    head: ['导出类型', '成功', '失败', '总计'],
    colWidths: [25, 10, 10, 10],
  });

  Object.entries(results.summary.byType).forEach(([type, stats]) => {
    const sizeConfig = COVER_SIZES[type];
    typeTable.push([
      sizeConfig?.name || type,
      stats.success,
      stats.failed,
      stats.total,
    ]);
  });

  console.log(typeTable.toString());

  if (results.covers.length > 0) {
    logger.section('各封面导出状态');

    const coverTable = new Table({
      head: ['封面', '电子刊', '社交图', '打印校样', '网页版', '状态'],
      colWidths: [20, 10, 10, 12, 10, 10],
    });

    results.covers.forEach(cover => {
      const statusIcon = cover.failedCount === 0 ? '✓ 完成' : 
                         cover.successCount > 0 ? '⚠ 部分' : '✗ 失败';
      
      coverTable.push([
        cover.name.substring(0, 18),
        formatStatus(cover.exports.digital?.success),
        formatStatus(cover.status.social),
        formatStatus(cover.exports.print_proof?.success),
        formatStatus(cover.status.web),
        statusIcon,
      ]);
    });

    console.log(coverTable.toString());
  }

  if (results.covers.some(c => c.failedCount > 0)) {
    logger.section('导出失败详情');
    
    results.covers.forEach(cover => {
      if (cover.failedCount > 0) {
        logger.warn(`封面: ${cover.name}`);
        Object.entries(cover.exports).forEach(([type, result]) => {
          if (!result.success) {
            console.log(`    - ${result.name}: ${result.error}`);
          }
        });
      }
    });
  }

  console.log();
  logger.success('导出完成！');
  logger.info(`所有文件已保存到: ${path.join(projectRoot, 'export')}/`);
}

function formatStatus(success) {
  if (success === true) return '✓';
  if (success === false) return '✗';
  return '—';
}

async function saveExportManifest(results, projectRoot) {
  const manifest = {
    exportedAt: new Date().toISOString(),
    summary: results.summary,
    covers: results.covers.map(cover => ({
      name: cover.name,
      source: cover.source,
      status: cover.status,
      successCount: cover.successCount,
      failedCount: cover.failedCount,
      exports: cover.exports,
    })),
  };

  const outputPath = path.join(projectRoot, 'export', 'export-manifest.json');
  await fs.ensureDir(path.dirname(outputPath));
  await fs.writeJson(outputPath, manifest, { spaces: 2 });
  logger.info(`导出清单已保存到: export/export-manifest.json`);

  const csvPath = path.join(projectRoot, 'export', 'export-summary.csv');
  let csvContent = '封面,电子刊,社交方图,社交故事,打印校样,网页版,缩略图,成功数,失败数\n';
  
  results.covers.forEach(cover => {
    csvContent += `"${cover.name}",`;
    csvContent += `${cover.exports.digital?.success ? '是' : '否'},`;
    csvContent += `${cover.exports.social_square?.success ? '是' : '否'},`;
    csvContent += `${cover.exports.social_story?.success ? '是' : '否'},`;
    csvContent += `${cover.exports.print_proof?.success ? '是' : '否'},`;
    csvContent += `${cover.exports.web?.success ? '是' : '否'},`;
    csvContent += `${cover.exports.thumbnail?.success ? '是' : '否'},`;
    csvContent += `${cover.successCount},${cover.failedCount}\n`;
  });

  await fs.writeFile(csvPath, csvContent, 'utf8');
  logger.info(`导出汇总 (CSV) 已保存到: export/export-summary.csv`);
}

module.exports = {
  export: exportCmd,
};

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

  const spinner = logger.progress('正在导出封面...');

  try {
    const results = await exportCovers(sourcePath, projectRoot, exportTypes, options);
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

async function exportCovers(sourcePath, projectRoot, exportTypes, options) {
  const results = {
    exported: [],
    failed: [],
    total: 0,
  };

  const sourceFiles = await findSourceImages(sourcePath);
  
  if (sourceFiles.length === 0) {
    logger.warn('未找到可导出的封面文件');
    return results;
  }

  const exportSizes = getExportSizes(exportTypes);

  for (const sourceFile of sourceFiles) {
    const baseName = path.basename(sourceFile, path.extname(sourceFile));
    
    for (const [sizeKey, sizeConfig] of Object.entries(exportSizes)) {
      try {
        const outputPath = getOutputPath(sizeKey, baseName, projectRoot, sizeConfig);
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
        results.exported.push({
          type: sizeKey,
          name: sizeConfig.name,
          input: path.relative(projectRoot, sourceFile),
          output: path.relative(projectRoot, outputPath),
          size: `${sizeConfig.width}x${sizeConfig.height}`,
          fileSize: fileUtils.formatFileSize(stats.size),
          dpi: sizeConfig.dpi,
        });
        results.total++;

      } catch (error) {
        results.failed.push({
          type: sizeKey,
          file: path.relative(projectRoot, sourceFile),
          error: error.message,
        });
      }
    }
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

function getOutputPath(sizeKey, baseName, projectRoot, sizeConfig) {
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
  logger.section('导出结果');

  logger.info(`共导出 ${results.total} 个文件`);
  logger.info(`成功: ${results.exported.length} 个`);
  
  if (results.failed.length > 0) {
    logger.warn(`失败: ${results.failed.length} 个`);
  }

  console.log();
  logger.section('导出文件列表');

  const Table = require('cli-table3');
  const table = new Table({
    head: ['类型', '尺寸', '文件', '大小'],
    colWidths: [20, 18, 40, 15],
  });

  results.exported.forEach(item => {
    table.push([
      item.name,
      item.size,
      item.output,
      item.fileSize,
    ]);
  });

  console.log(table.toString());

  if (results.failed.length > 0) {
    logger.section('导出失败');
    results.failed.forEach(item => {
      logger.error(`${item.file} - ${item.error}`);
    });
  }

  console.log();
  logger.success('导出完成！');
  logger.info(`所有文件已保存到: ${path.join(projectRoot, 'export')}/`);
}

async function saveExportManifest(results, projectRoot) {
  const manifest = {
    exportedAt: new Date().toISOString(),
    totalFiles: results.total,
    successful: results.exported.length,
    failed: results.failed.length,
    files: results.exported,
  };

  const outputPath = path.join(projectRoot, 'export', 'export-manifest.json');
  await fs.ensureDir(path.dirname(outputPath));
  await fs.writeJson(outputPath, manifest, { spaces: 2 });
  logger.info(`导出清单已保存到: export/export-manifest.json`);
}

module.exports = {
  export: exportCmd,
};

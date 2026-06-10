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
    requestedFormats: [],
    summary: {
      totalCovers: 0,
      totalExports: 0,
      successCount: 0,
      failedCount: 0,
      skippedCount: 0,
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
  results.requestedFormats = Object.keys(exportSizes);

  const categoryMap = {
    digital: ['digital'],
    social: ['social_square', 'social_story'],
    print: ['print_proof'],
    web: ['web', 'thumbnail'],
  };

  for (const sourceFile of sourceFiles) {
    const baseName = path.basename(sourceFile, path.extname(sourceFile));
    const coverResult = {
      name: baseName,
      source: path.relative(projectRoot, sourceFile),
      exports: {},
      status: {
        digital: null,
        social: null,
        print: null,
        web: null,
      },
      requestedCategories: {
        digital: false,
        social: false,
        print: false,
        web: false,
      },
      successCount: 0,
      failedCount: 0,
      requestedCount: 0,
      isComplete: false,
    };

    Object.entries(categoryMap).forEach(([category, formats]) => {
      const hasRequested = formats.some(f => results.requestedFormats.includes(f));
      coverResult.requestedCategories[category] = hasRequested;
    });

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
        coverResult.requestedCount++;
        results.summary.successCount++;
        results.summary.totalExports++;

        if (!results.summary.byType[sizeKey]) {
          results.summary.byType[sizeKey] = { success: 0, failed: 0, skipped: 0, total: 0 };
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
        coverResult.requestedCount++;
        results.summary.failedCount++;
        results.summary.totalExports++;

        if (!results.summary.byType[sizeKey]) {
          results.summary.byType[sizeKey] = { success: 0, failed: 0, skipped: 0, total: 0 };
        }
        results.summary.byType[sizeKey].failed++;
        results.summary.byType[sizeKey].total++;
      }
    }

    Object.entries(categoryMap).forEach(([category, formats]) => {
      if (!coverResult.requestedCategories[category]) {
        coverResult.status[category] = null;
        return;
      }
      
      const requestedFormats = formats.filter(f => results.requestedFormats.includes(f));
      if (requestedFormats.length === 0) {
        coverResult.status[category] = null;
        return;
      }
      
      const allSuccess = requestedFormats.every(f => coverResult.exports[f]?.success === true);
      const anySuccess = requestedFormats.some(f => coverResult.exports[f]?.success === true);
      
      if (allSuccess) {
        coverResult.status[category] = true;
      } else if (anySuccess) {
        coverResult.status[category] = 'partial';
      } else {
        coverResult.status[category] = false;
      }
    });

    const activeCategories = Object.entries(coverResult.requestedCategories)
      .filter(([_, requested]) => requested)
      .map(([category, _]) => category);
    
    const allCategoriesComplete = activeCategories.every(cat => coverResult.status[cat] === true);
    coverResult.isComplete = allCategoriesComplete && activeCategories.length > 0;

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

  const completeCovers = results.covers.filter(c => c.isComplete).length;
  logger.info(`完整交付: ${completeCovers}/${results.summary.totalCovers} 个封面`);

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
      head: ['封面', '电子刊', '社交图', '打印校样', '网页版', '交付状态'],
      colWidths: [20, 10, 10, 12, 10, 12],
    });

    results.covers.forEach(cover => {
      let statusIcon;
      if (cover.isComplete) {
        statusIcon = '✓ 完整';
      } else if (cover.successCount > 0 && cover.failedCount === 0) {
        statusIcon = '⚠ 部分';
      } else if (cover.successCount > 0) {
        statusIcon = '⚠ 有失败';
      } else if (cover.requestedCount > 0) {
        statusIcon = '✗ 失败';
      } else {
        statusIcon = '— 未导出';
      }
      
      coverTable.push([
        cover.name.substring(0, 18),
        formatStatus(cover.status.digital),
        formatStatus(cover.status.social),
        formatStatus(cover.status.print),
        formatStatus(cover.status.web),
        statusIcon,
      ]);
    });

    console.log(coverTable.toString());

    const requestedCategories = new Set();
    results.covers.forEach(cover => {
      Object.entries(cover.requestedCategories).forEach(([cat, req]) => {
        if (req) requestedCategories.add(cat);
      });
    });
    
    if (requestedCategories.size < 4) {
      logger.info(`注: 本次仅导出了 ${requestedCategories.size} 类格式，其余类别显示为"—"表示未要求导出`);
    }
  }

  if (results.covers.some(c => c.failedCount > 0)) {
    logger.section('导出失败详情');
    
    results.covers.forEach(cover => {
      if (cover.failedCount > 0) {
        logger.warn(`封面: ${cover.name}`);
        Object.entries(cover.exports).forEach(([type, result]) => {
          if (result.success === false) {
            console.log(`    - ${result.name}: ${result.error}`);
          }
        });
      }
    });
  }

  console.log();
  if (completeCovers === results.summary.totalCovers && results.summary.totalCovers > 0) {
    logger.success('所有封面均已完整交付！');
  } else {
    logger.info(`已完整交付: ${completeCovers}/${results.summary.totalCovers} 个封面`);
  }
  logger.info(`所有文件已保存到: ${path.join(projectRoot, 'export')}/`);
}

function formatStatus(status) {
  if (status === null || status === undefined) return '—';
  if (status === true) return '✓';
  if (status === false) return '✗';
  if (status === 'partial') return '◐';
  return '—';
}

async function saveExportManifest(results, projectRoot) {
  const manifest = {
    exportedAt: new Date().toISOString(),
    requestedFormats: results.requestedFormats,
    summary: {
      ...results.summary,
      completeCovers: results.covers.filter(c => c.isComplete).length,
    },
    covers: results.covers.map(cover => ({
      name: cover.name,
      source: cover.source,
      status: cover.status,
      requestedCategories: cover.requestedCategories,
      successCount: cover.successCount,
      failedCount: cover.failedCount,
      requestedCount: cover.requestedCount,
      isComplete: cover.isComplete,
      exports: cover.exports,
    })),
  };

  const outputPath = path.join(projectRoot, 'export', 'export-manifest.json');
  await fs.ensureDir(path.dirname(outputPath));
  await fs.writeJson(outputPath, manifest, { spaces: 2 });
  logger.info(`导出清单已保存到: export/export-manifest.json`);

  const csvPath = path.join(projectRoot, 'export', 'export-summary.csv');
  const formatKeys = ['digital', 'social_square', 'social_story', 'print_proof', 'web', 'thumbnail'];
  const formatLabels = {
    digital: '电子刊',
    social_square: '社交方图',
    social_story: '社交故事',
    print_proof: '打印校样',
    web: '网页版',
    thumbnail: '缩略图',
  };
  
  let csvContent = '封面,';
  formatKeys.forEach(f => {
    csvContent += results.requestedFormats.includes(f) ? `${formatLabels[f]},` : '';
  });
  csvContent += '成功数,失败数,请求数,完整交付\n';
  
  results.covers.forEach(cover => {
    csvContent += `"${cover.name}",`;
    formatKeys.forEach(f => {
      if (results.requestedFormats.includes(f)) {
        if (cover.exports[f]?.success) {
          csvContent += '成功,';
        } else if (cover.exports[f]?.success === false) {
          csvContent += '失败,';
        } else {
          csvContent += '—,';
        }
      }
    });
    csvContent += `${cover.successCount},${cover.failedCount},${cover.requestedCount},${cover.isComplete ? '是' : '否'}\n`;
  });

  await fs.writeFile(csvPath, csvContent, 'utf8');
  logger.info(`导出汇总 (CSV) 已保存到: export/export-summary.csv`);

  await generateDeliveryNote(results, projectRoot);
}

async function generateDeliveryNote(results, projectRoot) {
  const notePath = path.join(projectRoot, 'export', 'DELIVERY-README.md');
  
  const categoryLabels = {
    digital: '电子刊',
    social: '社交图',
    print: '打印校样',
    web: '网页版',
  };

  let markdown = `# 封面交付说明\n\n`;
  markdown += `**生成时间**: ${new Date().toLocaleString('zh-CN')}\n\n`;
  
  const completeCovers = results.covers.filter(c => c.isComplete).length;
  const requestedFormats = results.requestedFormats;
  
  markdown += `## 交付概览\n\n`;
  markdown += `- **封面总数**: ${results.summary.totalCovers}\n`;
  markdown += `- **完整交付**: ${completeCovers}/${results.summary.totalCovers}\n`;
  markdown += `- **导出文件总数**: ${results.summary.successCount}\n`;
  markdown += `- **失败文件数**: ${results.summary.failedCount}\n`;
  markdown += `- **本次导出格式**: ${requestedFormats.join(', ')}\n\n`;
  
  if (completeCovers < results.summary.totalCovers) {
    markdown += `> ⚠️ 有 ${results.summary.totalCovers - completeCovers} 个封面未完整交付，请查看下方缺失项列表\n\n`;
  }

  markdown += `---\n\n`;
  markdown += `## 各封面交付明细\n\n`;

  results.covers.forEach(cover => {
    const statusIcon = cover.isComplete ? '✅' : '⚠️';
    markdown += `### ${statusIcon} ${cover.name}\n\n`;
    
    if (cover.isComplete) {
      markdown += `**交付状态**: 完整 ✓\n\n`;
    } else {
      markdown += `**交付状态**: 部分交付 / 有缺失 ⚠\n\n`;
    }
    
    markdown += `- 源文件: \`${cover.source}\`\n`;
    markdown += `- 成功: ${cover.successCount} / 失败: ${cover.failedCount} / 请求: ${cover.requestedCount}\n\n`;
    
    markdown += `| 分类 | 格式 | 状态 | 产出路径 | 尺寸 | DPI | 文件大小 |\n`;
    markdown += `|------|------|------|----------|------|-----|----------|\n`;

    Object.entries(categoryLabels).forEach(([category, label]) => {
      if (!cover.requestedCategories[category]) {
        return;
      }
      
      const categoryFormats = {
        digital: ['digital'],
        social: ['social_square', 'social_story'],
        print: ['print_proof'],
        web: ['web', 'thumbnail'],
      }[category] || [];
      
      categoryFormats.forEach(fmt => {
        if (!requestedFormats.includes(fmt)) return;
        
        const exp = cover.exports[fmt];
        if (exp?.success) {
          markdown += `| ${label} | ${exp.name} | ✅ 成功 | \`${exp.path}\` | ${exp.size} | ${exp.dpi} | ${exp.fileSize} |\n`;
        } else if (exp?.success === false) {
          markdown += `| ${label} | ${exp.name} | ❌ 失败 | - | - | - | ${exp.error} |\n`;
        }
      });
    });

    markdown += `\n`;
    
    if (!cover.isComplete) {
      markdown += `**缺失项**:\n\n`;
      Object.entries(cover.requestedCategories).forEach(([category, requested]) => {
        if (!requested) return;
        if (cover.status[category] !== true) {
          const missingDetail = [];
          const categoryFormats = {
            digital: ['digital'],
            social: ['social_square', 'social_story'],
            print: ['print_proof'],
            web: ['web', 'thumbnail'],
          }[category] || [];
          
          categoryFormats.forEach(fmt => {
            if (!requestedFormats.includes(fmt)) return;
            const exp = cover.exports[fmt];
            if (!exp?.success) {
              missingDetail.push(`${COVER_SIZES[fmt]?.name || fmt}${exp?.error ? ` (${exp.error})` : ''}`);
            }
          });
          
          if (missingDetail.length > 0) {
            markdown += `- ❌ ${categoryLabels[category]}: ${missingDetail.join(', ')}\n`;
          }
        }
      });
      markdown += `\n`;
    }
    
    markdown += `---\n\n`;
  });

  markdown += `## 使用说明\n\n`;
  markdown += `1. 电子刊版本通常用于网站/App 展示，尺寸 ${COVER_SIZES.digital?.width}x${COVER_SIZES.digital?.height}\n`;
  markdown += `2. 社交图包含方图和故事两种尺寸，分别适用于不同平台\n`;
  markdown += `3. 打印校样已添加 3mm 出血线，DPI ${COVER_SIZES.print_proof?.dpi}，可直接送印\n`;
  markdown += `4. 如有缺失项，请将本说明反馈给设计师补齐素材后重新导出\n`;
  markdown += `\n`;

  await fs.writeFile(notePath, markdown, 'utf8');
  logger.info(`交付说明已保存到: export/DELIVERY-README.md`);
}

module.exports = {
  export: exportCmd,
};

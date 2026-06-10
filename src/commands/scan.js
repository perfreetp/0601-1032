const path = require('path');
const logger = require('../utils/logger');
const configManager = require('../utils/config');
const imageUtils = require('../utils/image');
const fileUtils = require('../utils/file');
const { COVER_SIZES } = require('../constants');

async function scan(options = {}) {
  logger.title('扫描图片素材');

  const config = configManager.get();
  const projectRoot = configManager.getProjectRoot();
  
  const scanDir = options.dir
    ? path.resolve(options.dir)
    : configManager.resolvePath('assets', 'images');

  if (!await fileUtils.exists(scanDir)) {
    logger.warn(`图片目录不存在: ${scanDir}`);
    logger.info('请将图片素材放入 assets/images/ 目录');
    return;
  }

  const spinner = logger.progress('正在扫描图片...');
  
  try {
    const images = await imageUtils.scanDirectory(scanDir);
    spinner.succeed(`扫描完成，共找到 ${images.length} 张图片`);

    if (images.length === 0) {
      logger.warn('未找到任何图片素材');
      return;
    }

    const results = analyzeImages(images, config);
    displayResults(results, scanDir, projectRoot);
    await saveScanResults(results, projectRoot);
    
    return results;
  } catch (error) {
    spinner.fail('扫描失败');
    logger.error(error.message);
    throw error;
  }
}

function analyzeImages(images, config) {
  const results = {
    total: images.length,
    valid: [],
    warnings: [],
    errors: [],
    bySize: {},
    byFormat: {},
    averageSize: { width: 0, height: 0 },
  };

  const targetSize = COVER_SIZES.digital;
  const minWidth = targetSize.width * 0.8;
  const minHeight = targetSize.height * 0.8;

  let totalWidth = 0;
  let totalHeight = 0;

  images.forEach(img => {
    totalWidth += img.width;
    totalHeight += img.height;

    if (!results.byFormat[img.format]) {
      results.byFormat[img.format] = 0;
    }
    results.byFormat[img.format]++;

    const sizeCategory = getSizeCategory(img.width, img.height);
    if (!results.bySize[sizeCategory]) {
      results.bySize[sizeCategory] = 0;
    }
    results.bySize[sizeCategory]++;

    const issues = [];

    if (img.width < minWidth || img.height < minHeight) {
      issues.push({
        type: 'size',
        severity: 'warning',
        message: `尺寸偏小 (${img.width}x${img.height})，建议至少 ${Math.round(minWidth)}x${Math.round(minHeight)}`,
      });
    }

    if (img.sharpness === '模糊') {
      issues.push({
        type: 'sharpness',
        severity: 'error',
        message: '图片清晰度不足，可能影响印刷质量',
      });
    }

    if (parseFloat(img.sizeMB) > 20) {
      issues.push({
        type: 'filesize',
        severity: 'warning',
        message: `文件较大 (${img.sizeMB}MB)，建议压缩优化`,
      });
    }

    if (img.dpi < 300) {
      issues.push({
        type: 'dpi',
        severity: 'warning',
        message: `DPI 较低 (${img.dpi})，打印建议 300 DPI`,
      });
    }

    const aspectRatioIdeal = targetSize.width / targetSize.height;
    const imgRatio = img.width / img.height;
    const ratioDiff = Math.abs(imgRatio - aspectRatioIdeal) / aspectRatioIdeal;
    if (ratioDiff > 0.2) {
      issues.push({
        type: 'ratio',
        severity: 'info',
        message: `比例与封面模板差异较大 (${imgRatio.toFixed(2)} vs ${aspectRatioIdeal.toFixed(2)})`,
      });
    }

    if (issues.length === 0) {
      results.valid.push(img);
    } else {
      const hasError = issues.some(i => i.severity === 'error');
      if (hasError) {
        results.errors.push({ ...img, issues });
      } else {
        results.warnings.push({ ...img, issues });
      }
    }
  });

  results.averageSize.width = Math.round(totalWidth / images.length);
  results.averageSize.height = Math.round(totalHeight / images.length);

  return results;
}

function getSizeCategory(width, height) {
  const megapixels = (width * height) / 1000000;
  
  if (megapixels >= 20) return '超高清 (≥20MP)';
  if (megapixels >= 10) return '高清 (10-20MP)';
  if (megapixels >= 5) return '标准 (5-10MP)';
  if (megapixels >= 2) return '一般 (2-5MP)';
  return '低清 (<2MP)';
}

function displayResults(results, scanDir, projectRoot) {
  logger.section('扫描结果概览');
  
  const Table = require('cli-table3');
  const summaryTable = new Table({
    head: ['统计项', '数量'],
    colWidths: [30, 15],
  });
  
  summaryTable.push(
    ['图片总数', results.total],
    ['合格图片', results.valid.length],
    ['警告图片', results.warnings.length],
    ['问题图片', results.errors.length],
  );
  
  console.log(summaryTable.toString());

  logger.section('平均尺寸');
  logger.info(`宽度: ${results.averageSize.width}px`);
  logger.info(`高度: ${results.averageSize.height}px`);

  logger.section('按格式分布');
  Object.entries(results.byFormat).forEach(([format, count]) => {
    logger.info(`${format.toUpperCase()}: ${count} 张`);
  });

  logger.section('按画质分布');
  Object.entries(results.bySize).forEach(([category, count]) => {
    logger.info(`${category}: ${count} 张`);
  });

  if (results.warnings.length > 0) {
    logger.section('警告图片');
    results.warnings.forEach(img => {
      const relPath = path.relative(projectRoot, img.path);
      logger.warn(relPath);
      img.issues.forEach(issue => {
        console.log(`    - ${issue.message}`);
      });
    });
  }

  if (results.errors.length > 0) {
    logger.section('问题图片');
    results.errors.forEach(img => {
      const relPath = path.relative(projectRoot, img.path);
      logger.error(relPath);
      img.issues.forEach(issue => {
        console.log(`    - ${issue.message}`);
      });
    });
  }

  logger.section('合格图片');
  if (results.valid.length > 0) {
    const imgTable = new Table({
      head: ['文件名', '尺寸', '格式', '大小', '清晰度'],
      colWidths: [30, 18, 10, 12, 10],
    });
    
    results.valid.slice(0, 10).forEach(img => {
      imgTable.push([
        path.basename(img.name),
        `${img.width}x${img.height}`,
        img.format,
        `${img.sizeKB} KB`,
        img.sharpness,
      ]);
    });
    
    console.log(imgTable.toString());
    
    if (results.valid.length > 10) {
      logger.info(`... 还有 ${results.valid.length - 10} 张合格图片`);
    }
  } else {
    logger.warn('没有完全合格的图片');
  }
}

async function saveScanResults(results, projectRoot) {
  const outputPath = path.join(projectRoot, 'review', 'scan-results.json');
  await fileUtils.writeJson(outputPath, results, { spaces: 2 });
  logger.info(`扫描结果已保存到: review/scan-results.json`);
}

module.exports = {
  scan,
};

const path = require('path');
const fs = require('fs-extra');
const logger = require('../utils/logger');
const configManager = require('../utils/config');
const imageUtils = require('../utils/image');
const fileUtils = require('../utils/file');
const { COVER_SIZES, IMAGE_EXTENSIONS } = require('../constants');

async function scan(options = {}) {
  logger.title('扫描图片素材');

  if (options.batch) {
    return await batchScan(options);
  }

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

  const qualityRules = getQualityRules(options, config);
  displayQualityRules(qualityRules);

  const spinner = logger.progress('正在扫描图片...');
  
  try {
    const images = await imageUtils.scanDirectory(scanDir);
    spinner.succeed(`扫描完成，共找到 ${images.length} 张图片`);

    if (images.length === 0) {
      logger.warn('未找到任何图片素材');
      return;
    }

    const results = analyzeImages(images, config, qualityRules);
    results.scanDir = scanDir;
    results.projectRoot = projectRoot;
    results.projectName = config.project?.name || path.basename(projectRoot);
    results.issue = config.magazine?.issue || '';
    results.qualityRules = qualityRules;
    
    displayResults(results, scanDir, projectRoot);
    displayIssuesByCause(results, projectRoot);
    await saveScanResults(results, projectRoot);
    
    return results;
  } catch (error) {
    spinner.fail('扫描失败');
    logger.error(error.message);
    throw error;
  }
}

async function batchScan(options = {}) {
  const baseDir = options.dir ? path.resolve(options.dir) : process.cwd();
  const { findProjects } = require('./batch');
  
  const spinner = logger.progress('正在扫描多期项目...');
  
  try {
    const projects = await findProjects(baseDir);
    spinner.succeed(`找到 ${projects.length} 个刊期项目`);

    if (projects.length === 0) {
      logger.warn('未找到任何刊期项目');
      return;
    }

    const allResults = [];
    const allIssues = [];
    
    for (const project of projects) {
      try {
        const projectConfig = await fs.readJson(project.configPath);
        const imagesDir = path.join(project.path, 'assets', 'images');
        
        if (!await fileUtils.exists(imagesDir)) {
          allResults.push({
            projectName: projectConfig.project?.name || project.name,
            issue: projectConfig.magazine?.issue || '',
            projectPath: project.path,
            skipped: true,
            reason: '图片目录不存在',
          });
          continue;
        }

        const qualityRules = getQualityRules(options, projectConfig);
        const images = await imageUtils.scanDirectory(imagesDir);
        
        if (images.length === 0) {
          allResults.push({
            projectName: projectConfig.project?.name || project.name,
            issue: projectConfig.magazine?.issue || '',
            projectPath: project.path,
            total: 0,
            valid: 0,
            warnings: 0,
            errors: 0,
          });
          continue;
        }

        const results = analyzeImages(images, projectConfig, qualityRules);
        results.projectName = projectConfig.project?.name || project.name;
        results.issue = projectConfig.magazine?.issue || '';
        results.projectPath = project.path;
        
        allResults.push({
          projectName: results.projectName,
          issue: results.issue,
          projectPath: results.projectPath,
          total: results.total,
          valid: results.valid.length,
          warnings: results.warnings.length,
          errors: results.errors.length,
        });

        Object.entries(results.issuesByCause).forEach(([causeKey, causeData]) => {
          causeData.images.forEach(img => {
            allIssues.push({
              project: results.projectName,
              issue: results.issue,
              cause: causeData.name,
              causeKey: causeKey,
              fileName: img.name,
              filePath: path.relative(project.path, img.path),
              current: img.current,
              required: img.required,
            });
          });
        });

        await saveScanResults(results, project.path);

      } catch (e) {
        allResults.push({
          projectName: project.name,
          projectPath: project.path,
          skipped: true,
          reason: e.message,
        });
      }
    }

    displayBatchScanResults(allResults, allIssues);
    await saveBatchScanResults(allResults, allIssues, baseDir);

    return { projects: allResults, issues: allIssues };

  } catch (error) {
    spinner.fail('批量扫描失败');
    logger.error(error.message);
    throw error;
  }
}

function displayBatchScanResults(projectResults, allIssues) {
  logger.section('多期扫描总览');

  const Table = require('cli-table3');
  const table = new Table({
    head: ['刊期', '项目', '总数', '合格', '警告', '问题', '状态'],
    colWidths: [12, 18, 8, 8, 8, 8, 12],
  });

  let totalImages = 0;
  let totalValid = 0;
  let totalWarnings = 0;
  let totalErrors = 0;

  projectResults.forEach(p => {
    if (p.skipped) {
      table.push([
        p.issue || '—',
        p.projectName.substring(0, 16),
        '—', '—', '—', '—',
        `! ${p.reason.substring(0, 8)}`,
      ]);
      return;
    }

    totalImages += p.total;
    totalValid += p.valid;
    totalWarnings += p.warnings;
    totalErrors += p.errors;

    let status;
    if (p.errors > 0) status = '✗ 有问题';
    else if (p.warnings > 0) status = '⚠ 警告';
    else if (p.valid === p.total && p.total > 0) status = '✓ 全部合格';
    else status = '◇ 无图片';

    table.push([
      p.issue || '—',
      p.projectName.substring(0, 16),
      p.total,
      p.valid,
      p.warnings,
      p.errors,
      status,
    ]);
  });

  console.log(table.toString());

  logger.section('不合格图片按原因汇总');

  if (allIssues.length === 0) {
    logger.success('所有项目均无不合格图片！');
    return;
  }

  const issuesByCause = {};
  allIssues.forEach(issue => {
    if (!issuesByCause[issue.causeKey]) {
      issuesByCause[issue.causeKey] = { name: issue.cause, count: 0, byProject: {} };
    }
    issuesByCause[issue.causeKey].count++;
    const projKey = `${issue.issue || issue.project}`;
    if (!issuesByCause[issue.causeKey].byProject[projKey]) {
      issuesByCause[issue.causeKey].byProject[projKey] = 0;
    }
    issuesByCause[issue.causeKey].byProject[projKey]++;
  });

  const causeTable = new Table({
    head: ['问题原因', '总数', '涉及刊期'],
    colWidths: [25, 10, 60],
  });

  Object.entries(issuesByCause).forEach(([key, data]) => {
    const projectBreakdown = Object.entries(data.byProject)
      .map(([proj, cnt]) => `${proj}:${cnt}`)
      .join(', ');
    causeTable.push([data.name, data.count, projectBreakdown.substring(0, 55)]);
  });

  console.log(causeTable.toString());

  console.log();
  logger.info(`扫描项目总数: ${projectResults.length}`);
  logger.info(`图片总计: ${totalImages} 张`);
  logger.success(`合格: ${totalValid} 张`);
  if (totalWarnings > 0) logger.warn(`警告: ${totalWarnings} 张`);
  if (totalErrors > 0) logger.error(`问题: ${totalErrors} 张`);
}

async function saveBatchScanResults(projectResults, allIssues, baseDir) {
  const jsonPath = path.join(baseDir, 'batch-scan-results.json');
  
  const output = {
    generatedAt: new Date().toISOString(),
    totalProjects: projectResults.length,
    summary: {
      totalImages: projectResults.reduce((s, p) => s + (p.total || 0), 0),
      totalValid: projectResults.reduce((s, p) => s + (p.valid || 0), 0),
      totalWarnings: projectResults.reduce((s, p) => s + (p.warnings || 0), 0),
      totalErrors: projectResults.reduce((s, p) => s + (p.errors || 0), 0),
    },
    projects: projectResults,
    issues: allIssues,
  };

  await fs.writeJson(jsonPath, output, { spaces: 2 });
  logger.info(`多期扫描汇总已保存到: ${path.relative(process.cwd(), jsonPath)}`);

  const csvPath = path.join(baseDir, 'batch-scan-issues.csv');
  let csvContent = '刊期,项目,问题原因,文件名,相对路径,当前值,要求值\n';
  
  allIssues.forEach(issue => {
    csvContent += `"${issue.issue || ''}","${issue.project}","${issue.cause}","${issue.fileName}","${issue.filePath}","${issue.current}","${issue.required}"\n`;
  });

  await fs.writeFile(csvPath, csvContent, 'utf8');
  logger.info(`设计师问题总清单 (CSV) 已保存到: ${path.relative(process.cwd(), csvPath)}`);
  logger.info('可直接将此 CSV 发给设计师按刊期补素材');
}

function getQualityRules(options, config) {
  const targetSize = COVER_SIZES.digital;
  
  const rules = {
    minWidth: parseInt(options.minWidth) || config.quality?.minWidth || Math.round(targetSize.width * 0.8),
    minHeight: parseInt(options.minHeight) || config.quality?.minHeight || Math.round(targetSize.height * 0.8),
    targetDpi: parseInt(options.dpi) || config.quality?.targetDpi || 300,
    allowedFormats: options.formats
      ? options.formats.split(',').map(f => f.trim().toLowerCase().replace('.', ''))
      : config.quality?.allowedFormats || ['jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff'],
    maxFileSizeMB: parseFloat(options.maxSize) || config.quality?.maxFileSizeMB || 20,
    minSharpness: options.sharpness || config.quality?.minSharpness || '一般',
    targetRatio: targetSize.width / targetSize.height,
    ratioTolerance: parseFloat(options.ratioTolerance) || config.quality?.ratioTolerance || 0.2,
  };

  return rules;
}

function displayQualityRules(rules) {
  logger.section('质检规则');

  logger.info(`最低尺寸: ${rules.minWidth} × ${rules.minHeight} px`);
  logger.info(`目标 DPI: ${rules.targetDpi} DPI`);
  logger.info(`允许格式: ${rules.allowedFormats.join(', ').toUpperCase()}`);
  logger.info(`最大文件: ${rules.maxFileSizeMB} MB`);
  logger.info(`最低清晰度: ${rules.minSharpness}`);
  logger.info(`目标比例: ${rules.targetRatio.toFixed(2)} (容差 ±${(rules.ratioTolerance * 100).toFixed(0)}%)`);
}

function analyzeImages(images, config, rules) {
  const results = {
    total: images.length,
    valid: [],
    warnings: [],
    errors: [],
    bySize: {},
    byFormat: {},
    averageSize: { width: 0, height: 0 },
    issuesByCause: {
      size: { name: '尺寸不足', images: [] },
      sharpness: { name: '清晰度不足', images: [] },
      filesize: { name: '文件过大', images: [] },
      dpi: { name: 'DPI 不足', images: [] },
      ratio: { name: '比例不符', images: [] },
      format: { name: '格式不支持', images: [] },
    },
  };

  let totalWidth = 0;
  let totalHeight = 0;

  const sharpnessLevels = { '模糊': 0, '一般': 1, '清晰': 2, '未知': 1 };
  const minSharpnessLevel = sharpnessLevels[rules.minSharpness] ?? 1;

  images.forEach(img => {
    totalWidth += img.width;
    totalHeight += img.height;

    const formatKey = img.format?.toLowerCase() || 'unknown';
    if (!results.byFormat[formatKey]) {
      results.byFormat[formatKey] = 0;
    }
    results.byFormat[formatKey]++;

    const sizeCategory = getSizeCategory(img.width, img.height);
    if (!results.bySize[sizeCategory]) {
      results.bySize[sizeCategory] = 0;
    }
    results.bySize[sizeCategory]++;

    const issues = [];

    if (img.width < rules.minWidth || img.height < rules.minHeight) {
      const issue = {
        type: 'size',
        severity: 'warning',
        message: `尺寸偏小 (${img.width}x${img.height})，要求至少 ${rules.minWidth}x${rules.minHeight}`,
      };
      issues.push(issue);
      results.issuesByCause.size.images.push({
        name: img.name,
        path: img.path,
        current: `${img.width}×${img.height}`,
        required: `${rules.minWidth}×${rules.minHeight}`,
      });
    }

    const sharpnessLevel = sharpnessLevels[img.sharpness] ?? 1;
    if (sharpnessLevel < minSharpnessLevel) {
      const issue = {
        type: 'sharpness',
        severity: 'error',
        message: `清晰度不足 (${img.sharpness})，最低要求 ${rules.minSharpness}`,
      };
      issues.push(issue);
      results.issuesByCause.sharpness.images.push({
        name: img.name,
        path: img.path,
        current: img.sharpness,
        required: rules.minSharpness,
      });
    }

    if (parseFloat(img.sizeMB) > rules.maxFileSizeMB) {
      const issue = {
        type: 'filesize',
        severity: 'warning',
        message: `文件较大 (${img.sizeMB}MB)，建议压缩到 ${rules.maxFileSizeMB}MB 以内`,
      };
      issues.push(issue);
      results.issuesByCause.filesize.images.push({
        name: img.name,
        path: img.path,
        current: `${img.sizeMB} MB`,
        required: `≤ ${rules.maxFileSizeMB} MB`,
      });
    }

    if (img.dpi < rules.targetDpi) {
      const issue = {
        type: 'dpi',
        severity: 'warning',
        message: `DPI 较低 (${img.dpi})，打印建议 ${rules.targetDpi} DPI`,
      };
      issues.push(issue);
      results.issuesByCause.dpi.images.push({
        name: img.name,
        path: img.path,
        current: `${img.dpi} DPI`,
        required: `${rules.targetDpi} DPI`,
      });
    }

    const imgRatio = img.width / img.height;
    const ratioDiff = Math.abs(imgRatio - rules.targetRatio) / rules.targetRatio;
    if (ratioDiff > rules.ratioTolerance) {
      const issue = {
        type: 'ratio',
        severity: 'info',
        message: `比例差异较大 (${imgRatio.toFixed(2)} vs ${rules.targetRatio.toFixed(2)})`,
      };
      issues.push(issue);
      results.issuesByCause.ratio.images.push({
        name: img.name,
        path: img.path,
        current: `${imgRatio.toFixed(2)}`,
        required: `${rules.targetRatio.toFixed(2)}`,
      });
    }

    const ext = path.extname(img.name).toLowerCase().replace('.', '');
    if (!rules.allowedFormats.includes(ext)) {
      const issue = {
        type: 'format',
        severity: 'warning',
        message: `格式不支持 (.${ext})，允许格式: ${rules.allowedFormats.join(', ').toUpperCase()}`,
      };
      issues.push(issue);
      results.issuesByCause.format.images.push({
        name: img.name,
        path: img.path,
        current: ext.toUpperCase(),
        required: rules.allowedFormats.join(', ').toUpperCase(),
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

  logger.section('合格图片');
  if (results.valid.length > 0) {
    const imgTable = new Table({
      head: ['文件名', '尺寸', '格式', '大小', '清晰度'],
      colWidths: [30, 18, 10, 12, 10],
    });
    
    results.valid.slice(0, 5).forEach(img => {
      imgTable.push([
        path.basename(img.name),
        `${img.width}x${img.height}`,
        img.format,
        `${img.sizeKB} KB`,
        img.sharpness,
      ]);
    });
    
    console.log(imgTable.toString());
    
    if (results.valid.length > 5) {
      logger.info(`... 还有 ${results.valid.length - 5} 张合格图片`);
    }
  } else {
    logger.warn('没有完全合格的图片');
  }
}

function displayIssuesByCause(results, projectRoot) {
  logger.section('问题图片按原因分组');

  const causes = Object.entries(results.issuesByCause);
  const hasIssues = causes.some(([_, data]) => data.images.length > 0);

  if (!hasIssues) {
    logger.success('所有图片均通过质检！');
    return;
  }

  const Table = require('cli-table3');

  causes.forEach(([key, data]) => {
    if (data.images.length === 0) return;

    console.log();
    logger.warn(`【${data.name}】 - ${data.images.length} 张`);

    const table = new Table({
      head: ['文件名', '当前值', '要求值'],
      colWidths: [35, 25, 25],
    });

    data.images.slice(0, 5).forEach(img => {
      table.push([
        img.name,
        img.current,
        img.required,
      ]);
    });

    console.log(table.toString());

    if (data.images.length > 5) {
      logger.info(`  ... 还有 ${data.images.length - 5} 张`);
    }
  });

  console.log();
  logger.info('可将各分类清单直接发给设计师补素材');
}

async function saveScanResults(results, projectRoot) {
  const outputPath = path.join(projectRoot, 'review', 'scan-results.json');
  
  const issuesSummary = {};
  Object.entries(results.issuesByCause).forEach(([key, data]) => {
    issuesSummary[key] = {
      name: data.name,
      count: data.images.length,
      images: data.images.map(img => ({
        name: img.name,
        path: path.relative(projectRoot, img.path),
        current: img.current,
        required: img.required,
      })),
    };
  });

  const outputData = {
    total: results.total,
    valid: results.valid.length,
    warnings: results.warnings.length,
    errors: results.errors.length,
    averageSize: results.averageSize,
    byFormat: results.byFormat,
    bySize: results.bySize,
    issuesByCause: issuesSummary,
    scannedAt: new Date().toISOString(),
  };

  await fileUtils.writeJson(outputPath, outputData, { spaces: 2 });
  logger.info(`扫描结果已保存到: review/scan-results.json`);

  const csvPath = path.join(projectRoot, 'review', 'scan-issues.csv');
  let csvContent = '原因,文件名,路径,当前值,要求值\n';
  
  Object.entries(issuesSummary).forEach(([key, data]) => {
    data.images.forEach(img => {
      csvContent += `"${data.name}","${img.name}","${img.path}","${img.current}","${img.required}"\n`;
    });
  });

  await fs.writeFile(csvPath, csvContent, 'utf8');
  logger.info(`问题清单 (CSV) 已保存到: review/scan-issues.csv`);
}

module.exports = {
  scan,
  getQualityRules,
};

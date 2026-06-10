const path = require('path');
const fs = require('fs-extra');
const logger = require('../utils/logger');
const fileUtils = require('../utils/file');
const imageUtils = require('../utils/image');
const { CONFIG_FILENAME, COVER_SIZES } = require('../constants');

async function batch(options = {}) {
  logger.title('批量刊期清单');

  const baseDir = options.dir
    ? path.resolve(options.dir)
    : process.cwd();

  const spinner = logger.progress('正在扫描刊期项目...');

  try {
    const projects = await findProjects(baseDir);
    spinner.succeed(`找到 ${projects.length} 个刊期项目`);

    if (projects.length === 0) {
      logger.warn('未找到任何刊期项目');
      logger.info('请确保目录中包含 cover.config.json 的项目');
      return;
    }

    const summary = await collectProjectSummaries(projects);
    displayBatchSummary(summary);
    
    if (options.output) {
      await exportBatchSummary(summary, path.resolve(options.output));
    } else {
      await saveBatchSummary(summary, baseDir);
    }

    return summary;
  } catch (error) {
    spinner.fail('批量扫描失败');
    logger.error(error.message);
    throw error;
  }
}

async function findProjects(baseDir) {
  const projects = [];
  
  const scan = async (dir, depth = 0) => {
    if (depth > 5) return;
    
    try {
      const files = await fs.readdir(dir);
      
      const configPath = path.join(dir, CONFIG_FILENAME);
      if (await fs.pathExists(configPath)) {
        projects.push({
          path: dir,
          configPath,
          name: path.basename(dir),
        });
        return;
      }
      
      for (const file of files) {
        const fullPath = path.join(dir, file);
        const stat = await fs.stat(fullPath);
        if (stat.isDirectory()) {
          await scan(fullPath, depth + 1);
        }
      }
    } catch (e) {
      // skip inaccessible directories
    }
  };

  await scan(baseDir);
  return projects;
}

async function collectProjectSummaries(projects) {
  const summaries = [];

  for (const project of projects) {
    try {
      const summary = await analyzeProject(project);
      summaries.push(summary);
    } catch (e) {
      summaries.push({
        name: project.name,
        path: project.path,
        status: 'error',
        error: e.message,
      });
    }
  }

  return summaries.sort((a, b) => {
    if (a.status === 'error') return 1;
    if (b.status === 'error') return -1;
    return a.name.localeCompare(b.name);
  });
}

async function analyzeProject(project) {
  const config = await fs.readJson(project.configPath);
  const projectRoot = project.path;

  const summary = {
    name: config.project?.name || project.name,
    issue: config.magazine?.issue || '',
    magazine: config.magazine?.name || '',
    path: project.path,
    relativePath: path.relative(process.cwd(), project.path),
    status: 'active',
    createdAt: config.project?.createdAt || '',
    layout: config.layout?.templateName || '未知',
    theme: config.brand?.paletteName || '未知',
    assets: {
      imageCount: 0,
      imageSize: 0,
    },
    covers: {
      draftCount: 0,
      finalCount: 0,
    },
    export: {
      hasExport: false,
      exportedFiles: 0,
      byType: {},
    },
    review: {
      criticalIssues: 0,
      warningIssues: 0,
      infoIssues: 0,
      hasReviewReport: false,
    },
    missingImages: false,
  };

  const imagesDir = path.join(projectRoot, 'assets', 'images');
  if (await fs.pathExists(imagesDir)) {
    const images = await imageUtils.scanDirectory(imagesDir);
    summary.assets.imageCount = images.length;
    summary.assets.imageSize = images.reduce((sum, img) => sum + img.size, 0);
    
    if (images.length === 0) {
      summary.missingImages = true;
    }
  } else {
    summary.missingImages = true;
  }

  const draftDir = path.join(projectRoot, 'covers', 'draft');
  if (await fs.pathExists(draftDir)) {
    const draftFiles = await fileUtils.listFiles(draftDir, {
      extensions: ['.jpg', '.jpeg', '.png', '.webp', '.svg'],
      recursive: false,
    });
    summary.covers.draftCount = draftFiles.length;
  }

  const finalDir = path.join(projectRoot, 'covers', 'final');
  if (await fs.pathExists(finalDir)) {
    const finalFiles = await fileUtils.listFiles(finalDir, {
      extensions: ['.jpg', '.jpeg', '.png', '.webp'],
      recursive: false,
    });
    summary.covers.finalCount = finalFiles.length;
  }

  const exportDir = path.join(projectRoot, 'export');
  if (await fs.pathExists(exportDir)) {
    summary.export.hasExport = true;
    const exportFiles = await fileUtils.listFiles(exportDir, {
      extensions: ['.jpg', '.jpeg', '.png', '.webp'],
      recursive: true,
    });
    summary.export.exportedFiles = exportFiles.length;

    const types = ['digital', 'web', 'social', 'print', 'thumbnail'];
    for (const type of types) {
      const typeDir = path.join(exportDir, type);
      if (await fs.pathExists(typeDir)) {
        const files = await fileUtils.listFiles(typeDir, {
          extensions: ['.jpg', '.jpeg', '.png', '.webp'],
          recursive: true,
        });
        summary.export.byType[type] = files.length;
      } else {
        summary.export.byType[type] = 0;
      }
    }
  }

  const reviewReportPath = path.join(projectRoot, 'review', 'review-report.json');
  if (await fs.pathExists(reviewReportPath)) {
    summary.review.hasReviewReport = true;
    try {
      const report = await fs.readJson(reviewReportPath);
      summary.review.criticalIssues = report.summary?.critical || 0;
      summary.review.warningIssues = report.summary?.warning || 0;
      summary.review.infoIssues = report.summary?.info || 0;
    } catch (e) {
      // ignore read errors
    }
  }

  summary.overallStatus = getOverallStatus(summary);

  return summary;
}

function getOverallStatus(summary) {
  if (summary.review.criticalIssues > 0) {
    return 'critical';
  }
  if (summary.missingImages || summary.review.warningIssues > 0) {
    return 'warning';
  }
  if (summary.covers.draftCount > 0 && summary.export.hasExport) {
    return 'completed';
  }
  if (summary.covers.draftCount > 0) {
    return 'in_progress';
  }
  return 'pending';
}

function displayBatchSummary(summaries) {
  logger.section('刊期总览');

  const Table = require('cli-table3');
  const table = new Table({
    head: ['刊期', '杂志', '状态', '素材', '草稿', '导出', '严重', '警告'],
    colWidths: [18, 18, 12, 10, 10, 10, 10, 10],
  });

  const statusIcons = {
    completed: '✓ 完成',
    in_progress: '○ 进行中',
    pending: '◇ 待开始',
    warning: '⚠ 警告',
    critical: '✗ 严重',
    error: '! 错误',
  };

  summaries.forEach(s => {
    if (s.status === 'error') {
      table.push([
        s.name,
        '—',
        '! 错误',
        '—',
        '—',
        '—',
        '—',
        '—',
      ]);
    } else {
      table.push([
        s.issue || s.name,
        s.magazine ? s.magazine.substring(0, 15) : '—',
        statusIcons[s.overallStatus] || s.overallStatus,
        `${s.assets.imageCount} 张`,
        `${s.covers.draftCount} 张`,
        `${s.export.exportedFiles} 张`,
        s.review.criticalIssues,
        s.review.warningIssues,
      ]);
    }
  });

  console.log(table.toString());

  logger.section('统计摘要');

  const total = summaries.length;
  const completed = summaries.filter(s => s.overallStatus === 'completed').length;
  const inProgress = summaries.filter(s => s.overallStatus === 'in_progress').length;
  const warning = summaries.filter(s => s.overallStatus === 'warning').length;
  const critical = summaries.filter(s => s.overallStatus === 'critical').length;
  const pending = summaries.filter(s => s.overallStatus === 'pending').length;

  logger.info(`项目总数: ${total}`);
  logger.success(`已完成: ${completed}`);
  logger.info(`进行中: ${inProgress}`);
  logger.warn(`警告: ${warning}`);
  logger.error(`严重问题: ${critical}`);
  logger.info(`待开始: ${pending}`);

  const totalImages = summaries.reduce((sum, s) => sum + (s.assets?.imageCount || 0), 0);
  const totalExports = summaries.reduce((sum, s) => sum + (s.export?.exportedFiles || 0), 0);
  
  console.log();
  logger.info(`素材图片总计: ${totalImages} 张`);
  logger.info(`导出文件总计: ${totalExports} 张`);
}

async function saveBatchSummary(summaries, baseDir) {
  const outputPath = path.join(baseDir, 'batch-summary.json');
  await exportBatchSummary(summaries, outputPath);
}

async function exportBatchSummary(summaries, outputPath) {
  const data = {
    generatedAt: new Date().toISOString(),
    totalProjects: summaries.length,
    summary: {
      completed: summaries.filter(s => s.overallStatus === 'completed').length,
      inProgress: summaries.filter(s => s.overallStatus === 'in_progress').length,
      warning: summaries.filter(s => s.overallStatus === 'warning').length,
      critical: summaries.filter(s => s.overallStatus === 'critical').length,
      pending: summaries.filter(s => s.overallStatus === 'pending').length,
      totalImages: summaries.reduce((sum, s) => sum + (s.assets?.imageCount || 0), 0),
      totalExports: summaries.reduce((sum, s) => sum + (s.export?.exportedFiles || 0), 0),
    },
    projects: summaries,
  };

  await fs.ensureDir(path.dirname(outputPath));
  await fs.writeJson(outputPath, data, { spaces: 2 });
  logger.info(`批量汇总已保存到: ${path.relative(process.cwd(), outputPath)}`);
}

module.exports = {
  batch,
  findProjects,
  collectProjectSummaries,
};

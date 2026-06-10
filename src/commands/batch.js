const path = require('path');
const fs = require('fs-extra');
const logger = require('../utils/logger');
const fileUtils = require('../utils/file');
const imageUtils = require('../utils/image');
const { CONFIG_FILENAME, COVER_SIZES } = require('../constants');

const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff'];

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

    let summaries = await collectProjectSummaries(projects);
    
    if (options.filter) {
      summaries = applyFilter(summaries, options.filter);
      logger.info(`应用过滤 "${options.filter}": 剩余 ${summaries.length} 个项目`);
    }
    
    if (options.issue) {
      const issuePattern = options.issue.toLowerCase();
      summaries = summaries.filter(s => 
        s.issue?.toLowerCase().includes(issuePattern) || 
        s.name?.toLowerCase().includes(issuePattern)
      );
      logger.info(`筛选刊期 "${options.issue}": 剩余 ${summaries.length} 个项目`);
    }
    
    if (options.sort) {
      summaries = applySort(summaries, options.sort);
      logger.info(`按 "${options.sort}" 排序`);
    }

    displayBatchSummary(summaries, options);
    
    const outputData = {
      projects: summaries,
      filters: {
        filter: options.filter || null,
        issue: options.issue || null,
        sort: options.sort || null,
      },
    };
    
    if (options.output) {
      await exportBatchSummary(outputData, path.resolve(options.output));
    } else {
      await saveBatchSummary(outputData, baseDir);
    }

    return summaries;
  } catch (error) {
    spinner.fail('批量扫描失败');
    logger.error(error.message);
    throw error;
  }
}

function applyFilter(summaries, filter) {
  switch (filter) {
    case 'missing-images':
      return summaries.filter(s => s.missingImages);
    case 'no-export':
      return summaries.filter(s => !s.export.hasActualExport);
    case 'incomplete':
      return summaries.filter(s => s.overallStatus !== 'completed');
    case 'problems':
      return summaries.filter(s => 
        s.overallStatus === 'warning' || s.overallStatus === 'critical'
      );
    case 'active':
      return summaries.filter(s => 
        s.overallStatus === 'in_progress' || s.overallStatus === 'completed'
      );
    default:
      return summaries;
  }
}

function applySort(summaries, sortBy) {
  const sorted = [...summaries];
  
  switch (sortBy) {
    case 'status':
      const statusOrder = { critical: 0, warning: 1, pending: 2, in_progress: 3, completed: 4, error: 5 };
      return sorted.sort((a, b) => (statusOrder[a.overallStatus] ?? 9) - (statusOrder[b.overallStatus] ?? 9));
    case 'status-desc':
      const statusOrderDesc = { completed: 0, in_progress: 1, pending: 2, warning: 3, critical: 4, error: 5 };
      return sorted.sort((a, b) => (statusOrderDesc[a.overallStatus] ?? 9) - (statusOrderDesc[b.overallStatus] ?? 9));
    case 'export':
      return sorted.sort((a, b) => (b.export.exportedFiles || 0) - (a.export.exportedFiles || 0));
    case 'images':
      return sorted.sort((a, b) => (b.assets.imageCount || 0) - (a.assets.imageCount || 0));
    case 'issue':
      return sorted.sort((a, b) => (a.issue || '').localeCompare(b.issue || ''));
    case 'created':
      return sorted.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    case 'name':
    default:
      return sorted.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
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
    return (a.issue || a.name || '').localeCompare(b.issue || b.name || '');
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
      hasActualExport: false,
      exportedFiles: 0,
      byType: {},
      byCover: [],
      hasDeliveryNote: false,
      hasManifest: false,
      completeCovers: 0,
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
      extensions: IMAGE_EXTENSIONS,
      recursive: false,
    });
    summary.covers.finalCount = finalFiles.length;
  }

  const exportDir = path.join(projectRoot, 'export');
  if (await fs.pathExists(exportDir)) {
    summary.export.hasExport = true;
    
    const exportFiles = await fileUtils.listFiles(exportDir, {
      extensions: IMAGE_EXTENSIONS,
      recursive: true,
    });
    summary.export.exportedFiles = exportFiles.length;
    summary.export.hasActualExport = exportFiles.length > 0;

    const types = ['digital', 'web', 'social', 'print', 'thumbnail'];
    for (const type of types) {
      const typeDir = path.join(exportDir, type);
      if (await fs.pathExists(typeDir)) {
        const files = await fileUtils.listFiles(typeDir, {
          extensions: IMAGE_EXTENSIONS,
          recursive: true,
        });
        summary.export.byType[type] = files.length;
      } else {
        summary.export.byType[type] = 0;
      }
    }

    const manifestPath = path.join(exportDir, 'export-manifest.json');
    if (await fs.pathExists(manifestPath)) {
      summary.export.hasManifest = true;
      try {
        const manifest = await fs.readJson(manifestPath);
        summary.export.completeCovers = manifest.summary?.completeCovers || 0;
        summary.export.byCover = (manifest.covers || []).map(c => ({
          name: c.name,
          isComplete: c.isComplete,
          status: c.status,
          successCount: c.successCount,
          failedCount: c.failedCount,
        }));
      } catch (e) {
        // ignore
      }
    }

    const notePath = path.join(exportDir, 'DELIVERY-README.md');
    summary.export.hasDeliveryNote = await fs.pathExists(notePath);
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
  if (summary.covers.draftCount > 0 && summary.export.hasActualExport) {
    return 'completed';
  }
  if (summary.covers.draftCount > 0) {
    return 'in_progress';
  }
  return 'pending';
}

function displayBatchSummary(summaries, options = {}) {
  logger.section('刊期总览');

  const Table = require('cli-table3');
  const table = new Table({
    head: ['刊期', '杂志', '状态', '素材', '草稿', '已产出', '严重', '警告', '缺图'],
    colWidths: [14, 14, 12, 8, 8, 10, 8, 8, 8],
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
        '—',
      ]);
    } else {
      const exportStatus = s.export.hasActualExport 
        ? `${s.export.exportedFiles} 张` 
        : (s.export.hasExport ? '✗ 空目录' : '— 未导出');
      
      table.push([
        s.issue ? s.issue.substring(0, 12) : s.name.substring(0, 12),
        s.magazine ? s.magazine.substring(0, 12) : '—',
        statusIcons[s.overallStatus] || s.overallStatus,
        `${s.assets.imageCount}`,
        `${s.covers.draftCount}`,
        exportStatus,
        s.review.criticalIssues,
        s.review.warningIssues,
        s.missingImages ? '✗' : '—',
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

  const noExport = summaries.filter(s => !s.export.hasActualExport).length;
  const missingImgs = summaries.filter(s => s.missingImages).length;
  const emptyExportDirs = summaries.filter(s => s.export.hasExport && !s.export.hasActualExport).length;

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
  if (noExport > 0) logger.warn(`未真正产出文件: ${noExport} 个项目`);
  if (missingImgs > 0) logger.warn(`缺图项目: ${missingImgs} 个`);
  if (emptyExportDirs > 0) logger.warn(`空 export 目录: ${emptyExportDirs} 个 (目录存在但无图片文件)`);

  if (options.filter || options.issue || options.sort) {
    console.log();
    logger.info('当前筛选条件:');
    if (options.filter) logger.info(`  - 过滤类型: ${options.filter}`);
    if (options.issue) logger.info(`  - 刊期匹配: ${options.issue}`);
    if (options.sort) logger.info(`  - 排序方式: ${options.sort}`);
  }
}

async function saveBatchSummary(data, baseDir) {
  const outputPath = path.join(baseDir, 'batch-summary.json');
  await exportBatchSummary(data, outputPath);
}

async function exportBatchSummary(data, outputPath) {
  const summaries = Array.isArray(data) ? data : (data.projects || []);
  const filters = data.filters || {};
  
  const output = {
    generatedAt: new Date().toISOString(),
    filters: filters,
    totalProjects: summaries.length,
    summary: {
      completed: summaries.filter(s => s.overallStatus === 'completed').length,
      inProgress: summaries.filter(s => s.overallStatus === 'in_progress').length,
      warning: summaries.filter(s => s.overallStatus === 'warning').length,
      critical: summaries.filter(s => s.overallStatus === 'critical').length,
      pending: summaries.filter(s => s.overallStatus === 'pending').length,
      totalImages: summaries.reduce((sum, s) => sum + (s.assets?.imageCount || 0), 0),
      totalExports: summaries.reduce((sum, s) => sum + (s.export?.exportedFiles || 0), 0),
      noActualExport: summaries.filter(s => !s.export?.hasActualExport).length,
      missingImages: summaries.filter(s => s.missingImages).length,
      emptyExportDirs: summaries.filter(s => s.export?.hasExport && !s.export?.hasActualExport).length,
    },
    projects: summaries,
  };

  await fs.ensureDir(path.dirname(outputPath));
  await fs.writeJson(outputPath, output, { spaces: 2 });
  logger.info(`批量汇总已保存到: ${path.relative(process.cwd(), outputPath)}`);
}

module.exports = {
  batch,
  findProjects,
  collectProjectSummaries,
  applyFilter,
  applySort,
};

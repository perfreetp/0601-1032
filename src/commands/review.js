const path = require('path');
const fs = require('fs-extra');
const logger = require('../utils/logger');
const configManager = require('../utils/config');
const fileUtils = require('../utils/file');
const imageUtils = require('../utils/image');
const { COVER_SIZES, LAYOUT_TEMPLATES } = require('../constants');

async function review(options = {}) {
  logger.title('封面审查清单');

  const config = configManager.get();
  const projectRoot = configManager.getProjectRoot();

  const spinner = logger.progress('正在执行审查...');

  try {
    const reviewResults = await runAllChecks(config, projectRoot, options);
    spinner.succeed('审查完成');

    displayReviewSummary(reviewResults);
    await saveReviewReport(reviewResults, projectRoot);

    return reviewResults;
  } catch (error) {
    spinner.fail('审查失败');
    logger.error(error.message);
    throw error;
  }
}

async function runAllChecks(config, projectRoot, options) {
  const results = {
    summary: {
      totalIssues: 0,
      critical: 0,
      warning: 0,
      info: 0,
    },
    missingImages: await checkMissingImages(config, projectRoot),
    textOverflow: checkTextOverflow(config),
    copyright: checkCopyright(config),
    modifications: checkModificationList(config),
    imageQuality: await checkImageQuality(projectRoot),
    layoutCheck: checkLayoutCompliance(config),
    brandCheck: checkBrandConsistency(config),
  };

  results.summary.critical =
    results.missingImages.filter(i => i.severity === 'critical').length +
    results.textOverflow.filter(i => i.severity === 'critical').length +
    results.imageQuality.filter(i => i.severity === 'critical').length;

  results.summary.warning =
    results.missingImages.filter(i => i.severity === 'warning').length +
    results.textOverflow.filter(i => i.severity === 'warning').length +
    results.imageQuality.filter(i => i.severity === 'warning').length +
    results.layoutCheck.filter(i => i.severity === 'warning').length;

  results.summary.info =
    results.copyright.length +
    results.modifications.length +
    results.brandCheck.filter(i => i.severity === 'info').length;

  results.summary.totalIssues =
    results.summary.critical + results.summary.warning + results.summary.info;

  return results;
}

async function checkMissingImages(config, projectRoot) {
  const issues = [];
  const imagesDir = path.join(projectRoot, 'assets', 'images');
  const coversDir = path.join(projectRoot, 'covers', 'draft');

  if (!await fs.pathExists(imagesDir)) {
    issues.push({
      severity: 'critical',
      category: '缺图',
      item: '图片素材目录',
      description: 'assets/images/ 目录不存在',
      suggestion: '创建目录并放入封面图片素材',
    });
  } else {
    const imageFiles = await fileUtils.listFiles(imagesDir, {
      extensions: ['.jpg', '.jpeg', '.png', '.webp'],
      recursive: true,
    });

    if (imageFiles.length === 0) {
      issues.push({
        severity: 'critical',
        category: '缺图',
        item: '封面主图',
        description: '图片目录中没有找到任何图片素材',
        suggestion: '添加至少一张封面主图到 assets/images/ 目录',
      });
    }

    const sections = config.sections || [];
    const sectionImageCount = Math.floor(imageFiles.length / 2);
    
    if (sections.length > sectionImageCount) {
      issues.push({
        severity: 'warning',
        category: '缺图',
        item: '栏目配图',
        description: `栏目数量 (${sections.length}) 多于可用图片数量 (${imageFiles.length})`,
        suggestion: '补充栏目配图或减少栏目数量',
      });
    }
  }

  if (!await fs.pathExists(coversDir)) {
    issues.push({
      severity: 'info',
      category: '缺图',
      item: '封面草稿',
      description: 'covers/draft/ 目录不存在或为空',
      suggestion: '运行 cover layout 生成封面布局草稿',
    });
  } else {
    const coverFiles = await fileUtils.listFiles(coversDir, {
      extensions: ['.jpg', '.jpeg', '.png', '.svg'],
      recursive: false,
    });

    if (coverFiles.length === 0) {
      issues.push({
        severity: 'warning',
        category: '缺图',
        item: '封面设计稿',
        description: '封面草稿目录为空',
        suggestion: '添加封面设计稿或生成布局预览',
      });
    }
  }

  return issues;
}

function checkTextOverflow(config) {
  const issues = [];

  const magazineName = config.magazine?.name || '';
  const issueNumber = config.magazine?.issue || '';

  if (magazineName.length > 20) {
    issues.push({
      severity: 'warning',
      category: '文字溢出',
      item: '杂志名称',
      description: `杂志名称较长 (${magazineName.length} 字符)`,
      suggestion: '考虑缩短名称或使用更小字号/换行处理',
    });
  }

  if (issueNumber.length > 15) {
    issues.push({
      severity: 'info',
      category: '文字溢出',
      item: '刊期编号',
      description: `刊期编号较长 (${issueNumber.length} 字符)`,
      suggestion: '检查刊期区域宽度是否足够',
    });
  }

  const sections = config.sections || [];
  sections.forEach(section => {
    if (section.name && section.name.length > 12) {
      issues.push({
        severity: 'info',
        category: '文字溢出',
        item: `栏目: ${section.name}`,
        description: `栏目名称较长 (${section.name.length} 字符)`,
        suggestion: '考虑缩写或分两行显示',
      });
    }
  });

  const titleSize = config.typography?.titleSize || 72;
  const layoutTemplate = LAYOUT_TEMPLATES[config.layout?.template] || LAYOUT_TEMPLATES.classic;
  const titleAreaWidth = layoutTemplate.titleArea.width * COVER_SIZES.digital.width;
  
  const estimatedTitleWidth = magazineName.length * (titleSize * 0.6);
  if (estimatedTitleWidth > titleAreaWidth) {
    issues.push({
      severity: 'warning',
      category: '文字溢出',
      item: '标题区域',
      description: '标题文字可能超出标题区域宽度',
      suggestion: '减小字号、缩短标题或调整布局',
    });
  }

  return issues;
}

function checkCopyright(config) {
  const notes = [];

  if (!config.magazine?.publisher) {
    notes.push({
      category: '版权备注',
      item: '出版单位',
      description: '未填写出版单位信息',
      status: '待补充',
    });
  }

  if (!config.magazine?.publicationDate) {
    notes.push({
      category: '版权备注',
      item: '出版日期',
      description: '未设置出版日期',
      status: '待补充',
    });
  }

  notes.push({
    category: '版权备注',
    item: '图片版权',
    description: '请确认所有使用图片均已获得授权',
    status: '待确认',
  });

  notes.push({
    category: '版权备注',
    item: '字体授权',
    description: '请确认使用字体已获得商用授权',
    status: '待确认',
  });

  notes.push({
    category: '版权备注',
    item: '内容审核',
    description: '封面内容需符合出版规范和相关法规',
    status: '待审核',
  });

  if (config.brand?.paletteName) {
    notes.push({
      category: '版权备注',
      item: '品牌规范',
      description: `使用 ${config.brand.paletteName} 配色方案`,
      status: '已设置',
    });
  }

  return notes;
}

function checkModificationList(config) {
  const modifications = [];

  modifications.push({
    id: 1,
    category: '修改清单',
    priority: '高',
    task: '确认封面主图并替换占位图',
    status: '待处理',
    assignee: '设计师',
  });

  modifications.push({
    id: 2,
    category: '修改清单',
    priority: '高',
    task: '校对杂志名称和刊期编号文字',
    status: '待处理',
    assignee: '编辑',
  });

  modifications.push({
    id: 3,
    category: '修改清单',
    priority: '中',
    task: '调整各栏目图片和标题位置',
    status: '待处理',
    assignee: '设计师',
  });

  modifications.push({
    id: 4,
    category: '修改清单',
    priority: '中',
    task: '检查条码位置和尺寸是否规范',
    status: '待处理',
    assignee: '设计师',
  });

  modifications.push({
    id: 5,
    category: '修改清单',
    priority: '低',
    task: '确认最终配色方案',
    status: '待确认',
    assignee: '主编',
  });

  modifications.push({
    id: 6,
    category: '修改清单',
    priority: '低',
    task: '导出前最终校对所有文字',
    status: '待处理',
    assignee: '编辑',
  });

  const sections = config.sections || [];
  sections.forEach((section, index) => {
    modifications.push({
      id: 10 + index,
      category: '栏目修改',
      priority: '中',
      task: `${section.name} - 确认图片和标题内容`,
      status: '待处理',
      assignee: '栏目编辑',
    });
  });

  return modifications;
}

async function checkImageQuality(projectRoot) {
  const issues = [];
  const imagesDir = path.join(projectRoot, 'assets', 'images');

  if (!await fs.pathExists(imagesDir)) {
    return issues;
  }

  try {
    const images = await imageUtils.scanDirectory(imagesDir);
    const targetSize = COVER_SIZES.digital;

    images.forEach(img => {
      if (img.width < targetSize.width * 0.8 || img.height < targetSize.height * 0.8) {
        issues.push({
          severity: 'warning',
          category: '图片质量',
          item: img.name,
          description: `图片尺寸偏小 (${img.width}x${img.height})`,
          suggestion: '建议使用更高分辨率的图片',
        });
      }

      if (img.sharpness === '模糊') {
        issues.push({
          severity: 'critical',
          category: '图片质量',
          item: img.name,
          description: '图片清晰度不足',
          suggestion: '更换更清晰的原图',
        });
      }

      if (parseFloat(img.sizeMB) > 25) {
        issues.push({
          severity: 'info',
          category: '图片质量',
          item: img.name,
          description: `文件较大 (${img.sizeMB}MB)`,
          suggestion: '可考虑压缩优化以减小文件体积',
        });
      }
    });
  } catch (e) {
    // ignore errors
  }

  return issues;
}

function checkLayoutCompliance(config) {
  const issues = [];
  const layout = config.layout;

  if (!layout?.template) {
    issues.push({
      severity: 'warning',
      category: '版式规范',
      item: '版式模板',
      description: '未设置版式模板',
      suggestion: '运行 cover layout 选择版式模板',
    });
  }

  if (!layout?.bleed) {
    issues.push({
      severity: 'info',
      category: '版式规范',
      item: '出血设置',
      description: '未设置出血值 (默认 3mm)',
      suggestion: '根据打印需求确认出血尺寸',
    });
  }

  const safeArea = layout?.safeArea;
  if (!safeArea) {
    issues.push({
      severity: 'warning',
      category: '版式规范',
      item: '安全区',
      description: '未设置安全边距',
      suggestion: '重要内容应保持在安全区域内',
    });
  }

  return issues;
}

function checkBrandConsistency(config) {
  const issues = [];
  const brand = config.brand;

  if (!brand?.primaryColor) {
    issues.push({
      severity: 'warning',
      category: '品牌规范',
      item: '主色调',
      description: '未设置品牌主色',
      suggestion: '在 cover.config.json 中配置品牌色',
    });
  }

  if (brand?.primaryColor && brand?.backgroundColor) {
    const contrast = imageUtils.getContrastRatio(brand.primaryColor, brand.backgroundColor);
    if (contrast < 3) {
      issues.push({
        severity: 'warning',
        category: '品牌规范',
        item: '色彩对比度',
        description: `主色与背景对比度较低 (${contrast.toFixed(2)}:1)`,
        suggestion: '建议调整颜色以保证可读性',
      });
    } else {
      issues.push({
        severity: 'info',
        category: '品牌规范',
        item: '色彩对比度',
        description: `主色与背景对比度合格 (${contrast.toFixed(2)}:1)`,
        suggestion: '',
      });
    }
  }

  return issues;
}

function displayReviewSummary(results) {
  logger.section('审查概览');

  const Table = require('cli-table3');
  const summaryTable = new Table({
    head: ['严重程度', '数量'],
    colWidths: [20, 15],
  });

  summaryTable.push(
    ['严重问题', results.summary.critical],
    ['警告提示', results.summary.warning],
    ['信息备注', results.summary.info],
    ['总计', results.summary.totalIssues],
  );

  console.log(summaryTable.toString());

  if (results.missingImages.length > 0) {
    logger.section('缺图问题');
    results.missingImages.forEach(issue => {
      const icon = issue.severity === 'critical' ? '✗' : '⚠';
      const color = issue.severity === 'critical' ? 'red' : 'yellow';
      console.log(`  ${icon} ${issue.item}: ${issue.description}`);
      console.log(`    建议: ${issue.suggestion}`);
    });
  }

  if (results.textOverflow.length > 0) {
    logger.section('文字溢出风险');
    results.textOverflow.forEach(issue => {
      console.log(`  ⚠ ${issue.item}: ${issue.description}`);
      console.log(`    建议: ${issue.suggestion}`);
    });
  }

  if (results.copyright.length > 0) {
    logger.section('版权备注');
    results.copyright.forEach(note => {
      const statusIcon = note.status === '已设置' ? '✓' : '○';
      console.log(`  ${statusIcon} ${note.item}: ${note.description} [${note.status}]`);
    });
  }

  if (results.modifications.length > 0) {
    logger.section('修改清单');
    const modTable = new Table({
      head: ['优先级', '任务', '状态', '负责人'],
      colWidths: [10, 40, 12, 15],
    });

    results.modifications.slice(0, 10).forEach(mod => {
      const priorityColor = mod.priority === '高' ? 'red' : mod.priority === '中' ? 'yellow' : 'gray';
      modTable.push([
        mod.priority,
        mod.task,
        mod.status,
        mod.assignee,
      ]);
    });

    console.log(modTable.toString());

    if (results.modifications.length > 10) {
      logger.info(`... 还有 ${results.modifications.length - 10} 项修改任务`);
    }
  }

  if (results.imageQuality.length > 0) {
    logger.section('图片质量问题');
    results.imageQuality.forEach(issue => {
      const icon = issue.severity === 'critical' ? '✗' : '⚠';
      console.log(`  ${icon} ${issue.item}: ${issue.description}`);
      console.log(`    建议: ${issue.suggestion}`);
    });
  }

  console.log();
  
  if (results.summary.critical > 0) {
    logger.warn(`发现 ${results.summary.critical} 个严重问题，请优先处理`);
  } else if (results.summary.warning > 0) {
    logger.info(`发现 ${results.summary.warning} 个警告，建议检查`);
  } else {
    logger.success('未发现严重问题，整体状态良好！');
  }
}

async function saveReviewReport(results, projectRoot) {
  const reportPath = path.join(projectRoot, 'review', 'review-report.json');
  const markdownPath = path.join(projectRoot, 'review', 'review-report.md');

  await fs.ensureDir(path.dirname(reportPath));
  await fs.writeJson(reportPath, results, { spaces: 2 });

  const markdown = generateMarkdownReport(results);
  await fs.writeFile(markdownPath, markdown);

  logger.info(`审查报告已保存到: review/report.json`);
  logger.info(`审查报告 (Markdown): review/review-report.md`);
}

function generateMarkdownReport(results) {
  let md = '# 封面审查报告\n\n';
  md += `生成时间: ${new Date().toLocaleString()}\n\n`;
  
  md += '## 概览\n\n';
  md += `- 严重问题: ${results.summary.critical}\n`;
  md += `- 警告提示: ${results.summary.warning}\n`;
  md += `- 信息备注: ${results.summary.info}\n`;
  md += `- 总计: ${results.summary.totalIssues}\n\n`;

  if (results.missingImages.length > 0) {
    md += '## 缺图问题\n\n';
    results.missingImages.forEach(issue => {
      md += `### [${issue.severity.toUpperCase()}] ${issue.item}\n\n`;
      md += `- **描述**: ${issue.description}\n`;
      md += `- **建议**: ${issue.suggestion}\n\n`;
    });
  }

  if (results.textOverflow.length > 0) {
    md += '## 文字溢出风险\n\n';
    results.textOverflow.forEach(issue => {
      md += `### ${issue.item}\n\n`;
      md += `- **描述**: ${issue.description}\n`;
      md += `- **建议**: ${issue.suggestion}\n\n`;
    });
  }

  if (results.copyright.length > 0) {
    md += '## 版权备注\n\n';
    results.copyright.forEach(note => {
      md += `- **${note.item}** (${note.status}): ${note.description}\n`;
    });
    md += '\n';
  }

  if (results.modifications.length > 0) {
    md += '## 修改清单\n\n';
    md += '| 优先级 | 任务 | 状态 | 负责人 |\n';
    md += '|--------|------|------|--------|\n';
    results.modifications.forEach(mod => {
      md += `| ${mod.priority} | ${mod.task} | ${mod.status} | ${mod.assignee} |\n`;
    });
    md += '\n';
  }

  if (results.imageQuality.length > 0) {
    md += '## 图片质量\n\n';
    results.imageQuality.forEach(issue => {
      md += `### [${issue.severity.toUpperCase()}] ${issue.item}\n\n`;
      md += `- **描述**: ${issue.description}\n`;
      md += `- **建议**: ${issue.suggestion}\n\n`;
    });
  }

  return md;
}

module.exports = {
  review,
};

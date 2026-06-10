const path = require('path');
const fs = require('fs-extra');
const logger = require('../utils/logger');
const configManager = require('../utils/config');
const { FONT_PAIRINGS, TYPE_SCALES } = require('../constants');

async function type(options = {}) {
  logger.title('字体与排版');

  const config = configManager.get();
  const projectRoot = configManager.getProjectRoot();

  if (options.preview) {
    await generateTypePreview(config, projectRoot);
    return;
  }

  if (options.pairings) {
    displayFontPairings();
    return;
  }

  if (options.scales) {
    displayTypeScales(config);
    return;
  }

  displayCurrentTypography(config);
  displayTypeScaleDemo(config);
  displayLineHeightDemo(config);

  await saveTypographySpec(config, projectRoot);
}

function displayCurrentTypography(config) {
  logger.section('当前字体设置');

  const Table = require('cli-table3');
  const table = new Table({
    head: ['用途', '字体', '字号', '行高'],
    colWidths: [15, 20, 15, 15],
  });

  table.push(
    ['大标题', config.typography.titleFont, `${config.typography.titleSize}px`, '—'],
    ['副标题', config.typography.subtitleFont, `${config.typography.subtitleSize}px`, '—'],
    ['正文', config.typography.bodyFont, `${config.typography.bodySize}px`, `${config.typography.lineHeight}`],
  );

  console.log(table.toString());
}

function displayTypeScaleDemo(config) {
  logger.section('字号层级 (基于完全四度 1.333)');

  const baseSize = config.typography.bodySize;
  const ratio = TYPE_SCALES.perfectFourth.ratio;

  const levels = [
    { name: 'Display', level: 5, description: '超大标题' },
    { name: 'H1', level: 4, description: '一级标题' },
    { name: 'H2', level: 3, description: '二级标题' },
    { name: 'H3', level: 2, description: '三级标题' },
    { name: 'H4', level: 1, description: '四级标题' },
    { name: 'Body', level: 0, description: '正文' },
    { name: 'Small', level: -1, description: '小号文字' },
    { name: 'Caption', level: -2, description: '说明文字' },
  ];

  const Table = require('cli-table3');
  const table = new Table({
    head: ['级别', '字号', '行高', '说明'],
    colWidths: [15, 15, 15, 20],
  });

  levels.forEach(level => {
    const size = Math.round(baseSize * Math.pow(ratio, level.level));
    const lineHeight = Math.round(size * config.typography.lineHeight);
    table.push([
      level.name,
      `${size}px`,
      `${lineHeight}px`,
      level.description,
    ]);
  });

  console.log(table.toString());
}

function displayLineHeightDemo(config) {
  logger.section('行距对比');

  const baseSize = config.typography.bodySize;
  const lineHeights = [1.2, 1.4, 1.5, 1.6, 1.8, 2.0];

  logger.info(`正文字号: ${baseSize}px`);
  console.log();

  lineHeights.forEach(lh => {
    const spacing = Math.round(baseSize * lh) - baseSize;
    const rating = lh === 1.5 ? ' (推荐)' : '';
    logger.info(`行高 ${lh}: 行距 ${spacing}px${rating}`);
    
    const bars = Math.round(lh * 5);
    console.log(`  ${'█'.repeat(bars)} 段落行高示意`);
    console.log(`  ${'░'.repeat(bars)} 行距空间`);
    console.log();
  });
}

function displayFontPairings() {
  logger.section('字体组合推荐');

  FONT_PAIRINGS.forEach(pairing => {
    console.log(`\n  ${pairing.name}`);
    console.log(`    标题: ${pairing.title}`);
    console.log(`    副标题: ${pairing.subtitle}`);
    console.log(`    正文: ${pairing.body}`);
    console.log(`    特点: ${pairing.description}`);
  });

  console.log();
}

function displayTypeScales(config) {
  logger.section('字号比例系统');

  const baseSize = config.typography.bodySize;

  const Table = require('cli-table3');
  const table = new Table({
    head: ['比例系统', 'H1', 'H2', 'H3', '正文', 'Small'],
    colWidths: [20, 12, 12, 12, 12, 12],
  });

  Object.entries(TYPE_SCALES).forEach(([key, scale]) => {
    table.push([
      scale.name,
      `${Math.round(baseSize * Math.pow(scale.ratio, 4))}px`,
      `${Math.round(baseSize * Math.pow(scale.ratio, 3))}px`,
      `${Math.round(baseSize * Math.pow(scale.ratio, 2))}px`,
      `${baseSize}px`,
      `${Math.round(baseSize * Math.pow(scale.ratio, -1))}px`,
    ]);
  });

  console.log(table.toString());
}

async function generateTypePreview(config, projectRoot) {
  const spinner = logger.progress('生成字体预览...');

  try {
    const svg = createTypographySVG(config);
    const outputPath = path.join(projectRoot, 'covers', 'draft', 'typography-preview.svg');
    await fs.ensureDir(path.dirname(outputPath));
    await fs.writeFile(outputPath, svg);
    
    spinner.succeed('字体预览生成完成');
    logger.info(`预览图已保存到: covers/draft/typography-preview.svg`);

    displayTypographyPreviewSummary(config);

  } catch (error) {
    spinner.fail('预览生成失败');
    logger.error(error.message);
  }
}

function createTypographySVG(config) {
  const width = 800;
  const height = 1200;
  const padding = 60;

  const { titleFont, subtitleFont, bodyFont, titleSize, subtitleSize, bodySize, lineHeight } = config.typography;
  const { primaryColor, secondaryColor, textColor, backgroundColor } = config.brand;

  const baseSize = bodySize;
  const ratio = 1.333;

  let y = padding;

  let svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="100%" height="100%" fill="${backgroundColor}"/>
  
  <text x="${padding}" y="${y}" font-size="32" font-family="${titleFont}" fill="${primaryColor}" font-weight="bold">
    字体排版预览
  </text>
  `;

  y += 60;

  const displaySize = Math.round(baseSize * Math.pow(ratio, 5));
  svg += `
  <text x="${padding}" y="${y}" font-size="${displaySize}px" font-family="${titleFont}" fill="${primaryColor}" font-weight="bold">
    Display 超大标题
  </text>`;
  y += displaySize + 20;

  const h1Size = Math.round(baseSize * Math.pow(ratio, 4));
  svg += `
  <text x="${padding}" y="${y}" font-size="${h1Size}px" font-family="${titleFont}" fill="${primaryColor}" font-weight="bold">
    Heading 1 一级标题
  </text>`;
  y += h1Size + 20;

  const h2Size = Math.round(baseSize * Math.pow(ratio, 3));
  svg += `
  <text x="${padding}" y="${y}" font-size="${h2Size}px" font-family="${subtitleFont}" fill="${secondaryColor}" font-weight="bold">
    Heading 2 二级标题
  </text>`;
  y += h2Size + 20;

  const h3Size = Math.round(baseSize * Math.pow(ratio, 2));
  svg += `
  <text x="${padding}" y="${y}" font-size="${h3Size}px" font-family="${subtitleFont}" fill="${textColor}">
    Heading 3 三级标题
  </text>`;
  y += h3Size + 20;

  const h4Size = Math.round(baseSize * Math.pow(ratio, 1));
  svg += `
  <text x="${padding}" y="${y}" font-size="${h4Size}px" font-family="${subtitleFont}" fill="${textColor}">
    Heading 4 四级标题
  </text>`;
  y += h4Size + 30;

  svg += `
  <text x="${padding}" y="${y}" font-size="${bodySize}px" font-family="${bodyFont}" fill="${textColor}">
    Body 正文文字，用于段落内容。好的排版应该让阅读舒适流畅，
  </text>`;
  y += bodySize * lineHeight + 5;
  svg += `
  <text x="${padding}" y="${y}" font-size="${bodySize}px" font-family="${bodyFont}" fill="${textColor}">
    行距适中，字距合理，整体视觉节奏舒适自然。
  </text>`;
  y += bodySize * lineHeight + 20;

  const smallSize = Math.round(baseSize * Math.pow(ratio, -1));
  svg += `
  <text x="${padding}" y="${y}" font-size="${smallSize}px" font-family="${bodyFont}" fill="#999999">
    Small 小号文字，用于辅助说明和注释。
  </text>`;
  y += smallSize + 30;

  const captionSize = Math.round(baseSize * Math.pow(ratio, -2));
  svg += `
  <text x="${padding}" y="${y}" font-size="${captionSize}px" font-family="${bodyFont}" fill="#AAAAAA">
    Caption 说明文字，用于图片说明和脚注。
  </text>`;
  y += captionSize + 40;

  svg += `
  <line x1="${padding}" y1="${y}" x2="${width - padding}" y2="${y}" stroke="#DDDDDD" stroke-width="1"/>`;
  y += 30;

  svg += `
  <text x="${padding}" y="${y}" font-size="20" font-family="${titleFont}" fill="${primaryColor}" font-weight="bold">
    字体组合
  </text>`;
  y += 35;
  svg += `
  <text x="${padding}" y="${y}" font-size="16" font-family="${bodyFont}" fill="${textColor}">
    标题字体: ${titleFont}   |   副标题: ${subtitleFont}   |   正文: ${bodyFont}
  </text>`;
  y += 30;
  svg += `
  <text x="${padding}" y="${y}" font-size="16" font-family="${bodyFont}" fill="${textColor}">
    字号比例: 完全四度 (1.333)   |   基准字号: ${bodySize}px   |   行高: ${lineHeight}
  </text>`;

  svg += `
</svg>`;

  return svg;
}

function displayTypographyPreviewSummary(config) {
  logger.section('排版参数摘要');
  
  logger.info(`标题字体: ${config.typography.titleFont}`);
  logger.info(`副标题字体: ${config.typography.subtitleFont}`);
  logger.info(`正文字体: ${config.typography.bodyFont}`);
  logger.info(`基准字号: ${config.typography.bodySize}px`);
  logger.info(`行高比例: ${config.typography.lineHeight}`);
  logger.info(`标题字号: ${config.typography.titleSize}px`);
  logger.info(`副标题字号: ${config.typography.subtitleSize}px`);
  
  console.log();
  logger.success('字体预览已生成！');
}

async function saveTypographySpec(config, projectRoot) {
  const spec = {
    typography: config.typography,
    typeScale: {
      name: '完全四度',
      ratio: 1.333,
      baseSize: config.typography.bodySize,
      levels: generateTypeScaleLevels(config.typography.bodySize, 1.333),
    },
    pairings: FONT_PAIRINGS,
  };

  const outputPath = path.join(projectRoot, 'templates', 'typography-spec.json');
  await fs.ensureDir(path.dirname(outputPath));
  await fs.writeJson(outputPath, spec, { spaces: 2 });
  logger.info(`排版规范已保存到: templates/typography-spec.json`);
}

function generateTypeScaleLevels(baseSize, ratio) {
  const levels = [];
  
  for (let i = -2; i <= 5; i++) {
    const size = Math.round(baseSize * Math.pow(ratio, i));
    const names = {
      '-2': 'Caption',
      '-1': 'Small',
      '0': 'Body',
      '1': 'H4',
      '2': 'H3',
      '3': 'H2',
      '4': 'H1',
      '5': 'Display',
    };
    levels.push({
      name: names[i] || `Level ${i}`,
      size,
      level: i,
    });
  }
  
  return levels;
}

module.exports = {
  type,
};

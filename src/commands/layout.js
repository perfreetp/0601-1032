const path = require('path');
const fs = require('fs-extra');
const logger = require('../utils/logger');
const configManager = require('../utils/config');
const { LAYOUT_TEMPLATES, COVER_SIZES } = require('../constants');

async function layout(options = {}) {
  logger.title('生成封面布局');

  const config = configManager.get();
  const projectRoot = configManager.getProjectRoot();

  const templateKey = options.template || config.layout.template;
  const template = LAYOUT_TEMPLATES[templateKey];
  
  if (!template) {
    logger.error(`未知的版式模板: ${templateKey}`);
    logger.info(`可用模板: ${Object.keys(LAYOUT_TEMPLATES).join(', ')}`);
    return;
  }

  const spinner = logger.progress('生成布局方案...');

  try {
    const coverSize = COVER_SIZES.digital;
    const layoutData = generateLayoutData(template, coverSize, config);
    const gridLayout = generateGridLayout(config, coverSize, options);

    await saveLayoutPreview(layoutData, gridLayout, coverSize, projectRoot, config);
    await generateLayoutSpec(layoutData, gridLayout, projectRoot, config);

    spinner.succeed('布局生成完成');

    displayLayoutSummary(layoutData, gridLayout, template);
    
    return { layoutData, gridLayout };
  } catch (error) {
    spinner.fail('布局生成失败');
    logger.error(error.message);
    throw error;
  }
}

function generateLayoutData(template, coverSize, config) {
  const { width, height } = coverSize;

  const areaToPixels = (area) => ({
    x: Math.round(area.x * width),
    y: Math.round(area.y * height),
    width: Math.round(area.width * width),
    height: Math.round(area.height * height),
  });

  return {
    templateName: template.name,
    templateKey: Object.keys(LAYOUT_TEMPLATES).find(k => LAYOUT_TEMPLATES[k] === template),
    canvasSize: { width, height },
    titleArea: {
      ...areaToPixels(template.titleArea),
      type: 'title',
      content: config.magazine.name,
      fontSize: config.typography.titleSize,
      font: config.typography.titleFont,
      color: config.brand.primaryColor,
      alignment: 'center',
    },
    coverImageArea: {
      ...areaToPixels(template.coverImageArea),
      type: 'image',
      content: '封面主图',
    },
    barcodeArea: {
      ...areaToPixels(template.barcodeArea),
      type: 'barcode',
      content: '条码区域',
    },
    issueArea: {
      ...areaToPixels(template.issueArea),
      type: 'issue',
      content: config.magazine.issue,
      fontSize: config.typography.subtitleSize,
      font: config.typography.subtitleFont,
      color: config.brand.textColor,
    },
    safeArea: {
      x: Math.round(width * 0.05),
      y: Math.round(height * 0.05),
      width: Math.round(width * 0.9),
      height: Math.round(height * 0.9),
    },
    bleedArea: {
      x: -Math.round(width * 0.03),
      y: -Math.round(height * 0.03),
      width: Math.round(width * 1.06),
      height: Math.round(height * 1.06),
    },
  };
}

function generateGridLayout(config, coverSize, options = {}) {
  const sections = config.sections || [];
  const { width, height } = coverSize;
  
  const columns = parseInt(options.columns) || 3;
  const rows = Math.ceil(sections.length / columns);
  
  const grid = {
    columns,
    rows,
    gutter: 20,
    margin: 40,
    cells: [],
  };

  const availableWidth = width - grid.margin * 2 - grid.gutter * (columns - 1);
  const cellWidth = Math.round(availableWidth / columns);
  
  const gridTop = Math.round(height * 0.2);
  const gridHeight = Math.round(height * 0.5);
  const availableHeight = gridHeight - grid.gutter * (rows - 1);
  const cellHeight = Math.round(availableHeight / rows);

  sections.forEach((section, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    
    grid.cells.push({
      id: section.id,
      name: section.name,
      order: section.order,
      column: col,
      row,
      x: grid.margin + col * (cellWidth + grid.gutter),
      y: gridTop + row * (cellHeight + grid.gutter),
      width: cellWidth,
      height: cellHeight,
      hasImage: false,
      title: section.name,
    });
  });

  return grid;
}

async function saveLayoutPreview(layoutData, gridLayout, coverSize, projectRoot, config) {
  const svg = generateLayoutSVG(layoutData, gridLayout, coverSize, config);
  const outputPath = path.join(projectRoot, 'covers', 'draft', 'layout-preview.svg');
  await fs.ensureDir(path.dirname(outputPath));
  await fs.writeFile(outputPath, svg);
  
  logger.info(`布局预览图已保存到: covers/draft/layout-preview.svg`);
}

function generateLayoutSVG(layoutData, gridLayout, coverSize, config) {
  const { width, height } = coverSize;
  
  const areas = [
    { ...layoutData.titleArea, label: '标题区', color: config.brand.primaryColor + '20' },
    { ...layoutData.coverImageArea, label: '封面图区', color: '#E0E0E0' },
    { ...layoutData.barcodeArea, label: '条码区', color: '#F0F0F0' },
    { ...layoutData.issueArea, label: '刊期区', color: config.brand.secondaryColor + '20' },
  ];

  let svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <pattern id="grid" width="100" height="100" patternUnits="userSpaceOnUse">
      <path d="M 100 0 L 0 0 0 100" fill="none" stroke="#ddd" stroke-width="0.5"/>
    </pattern>
  </defs>
  
  <rect width="100%" height="100%" fill="white"/>
  <rect width="100%" height="100%" fill="url(#grid)"/>
  
  <rect x="${layoutData.safeArea.x}" y="${layoutData.safeArea.y}" 
        width="${layoutData.safeArea.width}" height="${layoutData.safeArea.height}"
        fill="none" stroke="#ff9999" stroke-width="2" stroke-dasharray="10,5"/>
  <text x="${layoutData.safeArea.x + 10}" y="${layoutData.safeArea.y + 25}" 
        font-size="24" fill="#ff6666" font-family="Arial">安全区</text>
`;

  areas.forEach(area => {
    svg += `
  <rect x="${area.x}" y="${area.y}" width="${area.width}" height="${area.height}"
        fill="${area.color}" stroke="${area.color.replace('20', '')}" stroke-width="2"/>
  <text x="${area.x + 10}" y="${area.y + 30}" font-size="28" font-family="Arial" 
        fill="#333" font-weight="bold">${area.label}</text>
  <text x="${area.x + 10}" y="${area.y + 60}" font-size="18" font-family="Arial" fill="#666">
    ${area.width} × ${area.height} px
  </text>`;
  });

  if (gridLayout && gridLayout.cells && gridLayout.cells.length > 0) {
    svg += `\n  <g id="section-grid">`;
    gridLayout.cells.forEach(cell => {
      svg += `
    <rect x="${cell.x}" y="${cell.y}" width="${cell.width}" height="${cell.height}"
          fill="${config.brand.accentColor}20" stroke="${config.brand.accentColor}" stroke-width="1.5" rx="8"/>
    <text x="${cell.x + cell.width / 2}" y="${cell.y + cell.height / 2}" 
          text-anchor="middle" dominant-baseline="middle"
          font-size="24" font-family="Arial" fill="#333">${cell.name}</text>`;
    });
    svg += `\n  </g>`;
  }

  svg += `\n  <text x="${width / 2}" y="${height - 30}" text-anchor="middle" 
        font-size="20" font-family="Arial" fill="#999">
    ${config.magazine.name} - ${config.magazine.issue} - ${layoutData.templateName}
  </text>\n</svg>`;

  return svg;
}

async function generateLayoutSpec(layoutData, gridLayout, projectRoot, config) {
  const specPath = path.join(projectRoot, 'templates', 'layout-spec.json');
  const spec = {
    name: config.project.name,
    issue: config.magazine.issue,
    template: layoutData.templateName,
    canvasSize: layoutData.canvasSize,
    areas: {
      title: layoutData.titleArea,
      coverImage: layoutData.coverImageArea,
      barcode: layoutData.barcodeArea,
      issue: layoutData.issueArea,
    },
    safeArea: layoutData.safeArea,
    bleedArea: layoutData.bleedArea,
    grid: gridLayout,
    sections: config.sections,
  };
  
  await fs.writeJson(specPath, spec, { spaces: 2 });
  logger.info(`布局规范已保存到: templates/layout-spec.json`);
}

function displayLayoutSummary(layoutData, gridLayout, template) {
  logger.section('布局概览');
  
  logger.info(`版式模板: ${template.name}`);
  logger.info(`画布尺寸: ${layoutData.canvasSize.width} × ${layoutData.canvasSize.height} px`);
  
  logger.section('主要区域');
  
  const Table = require('cli-table3');
  const table = new Table({
    head: ['区域', '位置 (x,y)', '尺寸 (宽×高)'],
    colWidths: [15, 25, 30],
  });
  
  table.push(
    ['标题区', `(${layoutData.titleArea.x}, ${layoutData.titleArea.y})`, `${layoutData.titleArea.width} × ${layoutData.titleArea.height}`],
    ['封面图区', `(${layoutData.coverImageArea.x}, ${layoutData.coverImageArea.y})`, `${layoutData.coverImageArea.width} × ${layoutData.coverImageArea.height}`],
    ['条码区', `(${layoutData.barcodeArea.x}, ${layoutData.barcodeArea.y})`, `${layoutData.barcodeArea.width} × ${layoutData.barcodeArea.height}`],
    ['刊期区', `(${layoutData.issueArea.x}, ${layoutData.issueArea.y})`, `${layoutData.issueArea.width} × ${layoutData.issueArea.height}`],
    ['安全区', `(${layoutData.safeArea.x}, ${layoutData.safeArea.y})`, `${layoutData.safeArea.width} × ${layoutData.safeArea.height}`],
  );
  
  console.log(table.toString());
  
  if (gridLayout.cells.length > 0) {
    logger.section('栏目网格');
    logger.info(`栏目数: ${gridLayout.cells.length}`);
    logger.info(`网格布局: ${gridLayout.columns} 列 × ${gridLayout.rows} 行`);
    
    const gridTable = new Table({
      head: ['栏目', '位置', '尺寸'],
      colWidths: [15, 25, 25],
    });
    
    gridLayout.cells.slice(0, 6).forEach(cell => {
      gridTable.push([
        cell.name,
        `(${cell.x}, ${cell.y})`,
        `${cell.width} × ${cell.height}`,
      ]);
    });
    
    console.log(gridTable.toString());
  }
  
  logger.success('布局生成完成！');
}

module.exports = {
  layout,
  generateLayoutData,
  generateGridLayout,
};

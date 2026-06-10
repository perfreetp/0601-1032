const fs = require('fs-extra');
const path = require('path');
const inquirer = require('inquirer');
const logger = require('../utils/logger');
const configManager = require('../utils/config');
const fileUtils = require('../utils/file');
const { PROJECT_STRUCTURE, LAYOUT_TEMPLATES, COLOR_PALETTES, CONFIG_FILENAME } = require('../constants');

async function init(options = {}) {
  logger.title('初始化刊期项目');

  const targetDir = path.resolve(options.dir || process.cwd());
  const projectName = path.basename(targetDir);

  if (fs.existsSync(path.join(targetDir, CONFIG_FILENAME))) {
    logger.warn('该目录已存在刊期项目配置，是否覆盖？');
    const { confirm } = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'confirm',
        message: '覆盖现有项目配置？',
        default: false,
      },
    ]);
    if (!confirm) {
      logger.info('已取消初始化');
      return;
    }
  }

  const answers = await promptProjectInfo(options, projectName);

  const spinner = logger.progress('创建项目结构...');

  try {
    for (const dir of PROJECT_STRUCTURE) {
      await fs.ensureDir(path.join(targetDir, dir));
    }

    const config = createProjectConfig(answers, targetDir);
    configManager.save(config, targetDir);

    await createTemplateFiles(targetDir, config);

    spinner.succeed('项目初始化完成');

    printProjectSummary(config, targetDir);
  } catch (error) {
    spinner.fail('初始化失败');
    logger.error(error.message);
    throw error;
  }
}

async function promptProjectInfo(options, defaultName) {
  const questions = [];

  if (!options.name) {
    questions.push({
      type: 'input',
      name: 'name',
      message: '刊期名称:',
      default: defaultName,
    });
  }

  if (!options.issue) {
    questions.push({
      type: 'input',
      name: 'issue',
      message: '刊期编号:',
      default: '2024-01',
    });
  }

  if (!options.theme) {
    questions.push({
      type: 'list',
      name: 'theme',
      message: '选择主题配色:',
      choices: Object.entries(COLOR_PALETTES).map(([key, val]) => ({
        name: `${val.name} - ${val.mood}`,
        value: key,
      })),
      default: 'warm',
    });
  }

  if (!options.layout) {
    questions.push({
      type: 'list',
      name: 'layout',
      message: '选择版式模板:',
      choices: Object.entries(LAYOUT_TEMPLATES).map(([key, val]) => ({
        name: val.name,
        value: key,
      })),
      default: 'classic',
    });
  }

  if (!options.magazine) {
    questions.push({
      type: 'input',
      name: 'magazine',
      message: '杂志名称:',
      default: 'Design Magazine',
    });
  }

  if (!options.publisher) {
    questions.push({
      type: 'input',
      name: 'publisher',
      message: '出版单位:',
      default: '',
    });
  }

  if (questions.length === 0) {
    return options;
  }

  const answers = await inquirer.prompt(questions);
  return { ...options, ...answers };
}

function createProjectConfig(answers, targetDir) {
  const palette = COLOR_PALETTES[answers.theme] || COLOR_PALETTES.warm;
  const layout = LAYOUT_TEMPLATES[answers.layout] || LAYOUT_TEMPLATES.classic;

  return {
    project: {
      name: answers.name || path.basename(targetDir),
      version: '1.0.0',
      createdAt: new Date().toISOString(),
    },
    magazine: {
      name: answers.magazine || 'Design Magazine',
      publisher: answers.publisher || '',
      issue: answers.issue || '2024-01',
      publicationDate: '',
    },
    brand: {
      primaryColor: palette.colors[0],
      secondaryColor: palette.colors[1],
      accentColor: palette.colors[2],
      backgroundColor: '#FFFFFF',
      textColor: '#333333',
      paletteName: palette.name,
      palette: palette.colors,
    },
    layout: {
      template: answers.layout || 'classic',
      templateName: layout.name,
      titleArea: layout.titleArea,
      coverImageArea: layout.coverImageArea,
      barcodeArea: layout.barcodeArea,
      issueArea: layout.issueArea,
      bleed: 3,
      safeArea: 5,
    },
    typography: {
      titleFont: 'Georgia',
      subtitleFont: 'Georgia',
      bodyFont: 'Arial',
      titleSize: 72,
      subtitleSize: 36,
      bodySize: 12,
      lineHeight: 1.5,
      letterSpacing: 0,
    },
    sections: [
      { id: 'cover', name: '封面', order: 1 },
      { id: 'contents', name: '目录', order: 2 },
      { id: 'feature', name: '特别策划', order: 3 },
      { id: 'lifestyle', name: '生活方式', order: 4 },
      { id: 'culture', name: '文化艺术', order: 5 },
    ],
    assets: {
      images: [],
      covers: [],
    },
    review: {
      missingImages: [],
      textOverflow: [],
      copyrightNotes: [],
      modificationList: [],
    },
  };
}

async function createTemplateFiles(targetDir, config) {
  const brandGuidePath = path.join(targetDir, 'templates', 'brand-guide.md');
  const brandGuide = `# 品牌规范

## ${config.magazine.name} - ${config.magazine.issue}

### 品牌色

- 主色: ${config.brand.primaryColor}
- 辅助色: ${config.brand.secondaryColor}
- 强调色: ${config.brand.accentColor}
- 背景色: ${config.brand.backgroundColor}
- 文字色: ${config.brand.textColor}

### 字体规范

- 标题字体: ${config.typography.titleFont}
- 副标题字体: ${config.typography.subtitleFont}
- 正文字体: ${config.typography.bodyFont}
- 标题字号: ${config.typography.titleSize}px
- 行高: ${config.typography.lineHeight}

### 版式规范

- 版式模板: ${config.layout.templateName}
- 出血: ${config.layout.bleed}mm
- 安全区: ${config.layout.safeArea}mm
`;

  await fs.writeFile(brandGuidePath, brandGuide);

  const sectionsPath = path.join(targetDir, 'templates', 'sections.json');
  await fs.writeJson(sectionsPath, config.sections, { spaces: 2 });
}

function printProjectSummary(config, targetDir) {
  logger.section('项目概览');
  
  logger.info(`项目名称: ${config.project.name}`);
  logger.info(`刊期: ${config.magazine.issue}`);
  logger.info(`杂志: ${config.magazine.name}`);
  logger.info(`版式: ${config.layout.templateName}`);
  
  logger.section('品牌色');
  
  const colors = config.brand.palette;
  colors.forEach((color, index) => {
    console.log(`  ${index + 1}. ${logger.color(color)(color)}  ${logger.color(color)('████████')}`);
  });
  
  logger.section('项目结构');
  
  console.log(`  ${targetDir}/`);
  PROJECT_STRUCTURE.forEach(dir => {
    console.log(`  ├── ${dir}/`);
  });
  console.log(`  └── ${CONFIG_FILENAME}`);
  
  console.log();
  logger.success('项目初始化完成！');
  logger.info(`使用以下命令开始工作: `);
  console.log();
  console.log('  cover scan     扫描图片素材');
  console.log('  cover layout   生成封面布局');
  console.log('  cover palette  配色分析');
  console.log('  cover type     字体预览');
  console.log('  cover export   导出封面');
  console.log('  cover review   审查清单');
  console.log();
}

module.exports = {
  init,
};

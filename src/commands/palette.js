const path = require('path');
const fs = require('fs-extra');
const logger = require('../utils/logger');
const configManager = require('../utils/config');
const imageUtils = require('../utils/image');
const { COLOR_PALETTES } = require('../constants');

async function palette(options = {}) {
  logger.title('配色分析与建议');

  const config = configManager.get();
  const projectRoot = configManager.getProjectRoot();

  if (options.image) {
    await analyzeImagePalette(path.resolve(options.image), config, projectRoot);
    return;
  }

  const allColors = collectAllColors = Object.entries(COLOR_PALETTES).map(([key, palette]) => ({
    id: key,
    ...palette,
  }));

  displayPaletteOverview(config);
  displayColorHarmony(config);
  displayPaletteSuggestions(config);
  
  if (options.suggest) {
    displayAlternativePalettes(config);
  }

  await savePaletteAnalysis(config, projectRoot);
}

function displayPaletteOverview(config) {
  logger.section('当前品牌色');

  const brandColors = [
    { name: '主色', value: config.brand.primaryColor },
    { name: '辅助色', value: config.brand.secondaryColor },
    { name: '强调色', value: config.brand.accentColor },
    { name: '背景色', value: config.brand.backgroundColor },
    { name: '文字色', value: config.brand.textColor },
  ];

  const Table = require('cli-table3');
  const table = new Table({
    head: ['颜色名称', '色值', '预览'],
    colWidths: [15, 15, 20],
  });

  brandColors.forEach(color => {
    table.push([
      color.name,
      color.value,
      colorBlock(color.value, 8),
    ]);
  });

  console.log(table.toString());
}

function displayColorHarmony(config) {
  logger.section('色彩搭配分析');

  const { primaryColor, secondaryColor, accentColor, textColor, backgroundColor } = config.brand;

  const primarySecondaryContrast = imageUtils.getContrastRatio(primaryColor, backgroundColor);
  textBgContrast = imageUtils.getContrastRatio(textColor, backgroundColor);
  accentBgContrast = imageUtils.getContrastRatio(accentColor, backgroundColor);

  logger.info(`主色 vs 背景色 对比度: ${primarySecondaryContrast.toFixed(2)}:1 ${getContrastRating(primarySecondaryContrast)}`);
  logger.info(`文字 vs 背景色 对比度: ${textBgContrast.toFixed(2)}:1 ${getContrastRating(textBgContrast)}`);
  logger.info(`强调色 vs 背景色 对比度: ${accentBgContrast.toFixed(2)}:1 ${getContrastRating(accentBgContrast)}`);

  const harmony = analyzeColorHarmony(primaryColor, secondaryColor, accentColor);
  logger.info(`配色和谐度: ${harmony.score}/10 - ${harmony.description}`);
}

function getContrastRating(ratio) {
  if (ratio >= 7) return '(AAA 优秀)';
  if (ratio >= 4.5) return '(AA 合格)';
  if (ratio >= 3) return '(最低要求)';
  return '(不达标)';
}

function analyzeColorHarmony(primary, secondary, accent) {
  const p = imageUtils.hexToRgb(primary);
  const s = imageUtils.hexToRgb(secondary);
  const a = imageUtils.hexToRgb(accent);

  if (!p || !s || !a) {
    return { score: 5, description: '无法分析' };
  }

  const hsl1 = rgbToHsl(p.r, p.g, p.b);
  const hsl2 = rgbToHsl(s.r, s.g, s.b);
  const hsl3 = rgbToHsl(a.r, a.g, a.b);

  const hueDiff1 = Math.abs(hsl1.h - hsl2.h);
  const hueDiff2 = Math.abs(hsl1.h - hsl3.h);

  let score = 5;
  let description = '普通';

  if (hueDiff1 < 30 || hueDiff1 > 330) {
    score += 2;
    description = '同类色 - 和谐统一';
  } else if (hueDiff1 > 30 && hueDiff1 < 90) {
    score += 3;
    description = '邻近色 - 自然和谐';
  } else if (hueDiff1 > 150 && hueDiff1 < 210) {
    score += 1;
    description = '对比色 - 视觉冲击';
  }

  const satAvg = (hsl1.s + hsl2.s + hsl3.s) / 3;
  if (satAvg > 30 && satAvg < 70) {
    score += 2;
  } else if (satAvg >= 70) {
    score -= 1;
  }

  score = Math.max(1, Math.min(10, score));

  return { score, description };
}

function rgbToHsl(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h, s;
  const l = (max + min) / 2;

  if (max === min) {
    h = s = 0;
  } else {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
    }
    h /= 6;
  }

  return {
    h: Math.round(h * 360),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

function displayPaletteSuggestions(config) {
  logger.section('配色优化建议');

  const suggestions = generateSuggestions(config.brand);

  suggestions.forEach((suggestion, index) => {
    console.log(`  ${index + 1}. ${suggestion.title}`);
    console.log(`     ${suggestion.description}`);
    if (suggestion.before && suggestion.after) {
      console.log(`     原: ${colorBlock(suggestion.before, 4)}  →  建议: ${colorBlock(suggestion.after, 4)}`);
    }
    console.log();
  });
}

function generateSuggestions(brand) {
  const suggestions = [];

  const textContrast = imageUtils.getContrastRatio(brand.textColor, brand.backgroundColor);
  if (textContrast < 4.5) {
    suggestions.push({
      title: '文字对比度不足',
      description: '文字与背景的对比度低于 WCAG AA 标准，建议加深文字颜色或使用更浅的背景',
      before: brand.textColor,
      after: darkenColor(brand.textColor, 0.2),
    });
  }

  const primaryContrast = imageUtils.getContrastRatio(brand.primaryColor, brand.backgroundColor);
  if (primaryContrast < 3) {
    suggestions.push({
      title: '主色辨识度不够突出',
      description: '主色与背景对比度较低，作为标题可能不够醒目',
      before: brand.primaryColor,
      after: darkenColor(brand.primaryColor, 0.15),
    });
  }

  suggestions.push({
    title: '增加中性色建议',
    description: '建议添加 2-3 个中性灰色调，用于辅助文字和边框',
    before: null,
    after: null,
  });

  suggestions.push({
    title: '渐变色方案',
    description: `可以考虑使用 ${brand.primaryColor} 到 ${brand.accentColor} 的渐变作为装饰元素`,
    before: brand.primaryColor,
    after: brand.accentColor,
  });

  return suggestions;
}

function darkenColor(hex, amount) {
  const rgb = imageUtils.hexToRgb(hex);
  if (!rgb) return hex;
  
  return imageUtils.rgbToHex(
    Math.max(0, Math.round(rgb.r * (1 - amount))),
    Math.max(0, Math.round(rgb.g * (1 - amount))),
    Math.max(0, Math.round(rgb.b * (1 - amount)))
  );
}

function lightenColor(hex, amount) {
  const rgb = imageUtils.hexToRgb(hex);
  if (!rgb) return hex;
  
  return imageUtils.rgbToHex(
    Math.min(255, Math.round(rgb.r + (255 - rgb.r) * amount)),
    Math.min(255, Math.round(rgb.g + (255 - rgb.g) * amount)),
    Math.min(255, Math.round(rgb.b + (255 - rgb.b) * amount))
  );
}

function displayAlternativePalettes(config) {
  logger.section('推荐配色方案');

  const palettes = Object.entries(COLOR_PALETTES);

  palettes.forEach(([key, palette]) => {
    console.log(`\n  ${palette.name} - ${palette.mood}`);
    const colorBlocks = palette.colors.map(c => colorBlock(c, 4)).join(' ');
    console.log(`    ${colorBlocks}`);
  });
}

async function analyzeImagePalette(imagePath, config, projectRoot) {
  if (!await fs.pathExists(imagePath)) {
    logger.error(`图片不存在: ${imagePath}`);
    return;
  }

  const spinner = logger.progress('正在提取图片配色...');

  try {
    const colors = await imageUtils.extractColors(imagePath, 6);
    spinner.succeed('配色提取完成');

    const brandPalette = [
      { name: '主色', hex: config.brand.primaryColor },
      { name: '辅助色', hex: config.brand.secondaryColor },
      { name: '强调色', hex: config.brand.accentColor },
      ...(config.brand.palette || []).map((hex, i) => ({ name: `品牌色${i + 1}`, hex })),
    ];

    const colorsWithBrandMatch = colors.map(color => {
      const match = imageUtils.findClosestColor(color.hex, brandPalette);
      return {
        ...color,
        brandMatch: {
          name: match.color?.name || '无匹配',
          hex: match.color?.hex || null,
          similarity: match.similarity,
        },
      };
    });

    logger.section('图片主色调');

    const Table = require('cli-table3');
    const table = new Table({
      head: ['排名', '提取色', '占比', '品牌色匹配', '相似度'],
      colWidths: [8, 18, 12, 22, 10],
    });

    colorsWithBrandMatch.forEach((color, index) => {
      const brandMatchText = color.brandMatch.hex
        ? `${colorBlock(color.brandMatch.hex, 3)} ${color.brandMatch.name}`
        : '无匹配';
      
      table.push([
        `${index + 1}`,
        colorBlock(color.hex, 4),
        `${color.percentage}%`,
        brandMatchText,
        `${color.brandMatch.similarity}%`,
      ]);
    });

    console.log(table.toString());

    const primaryColor = colors[0]?.hex || config.brand.primaryColor;
    const secondaryColor = colors[1]?.hex || config.brand.secondaryColor;

    logger.section('配色建议');
    logger.info(`可将主色调提取色作为本期主题色: ${colorBlock(primaryColor, 4)} ${primaryColor}`);
    logger.info(`辅助色可选用: ${colorBlock(secondaryColor, 4)} ${secondaryColor}`);

    const highSimilarityColors = colorsWithBrandMatch.filter(c => c.brandMatch.similarity >= 70);
    if (highSimilarityColors.length > 0) {
      logger.info(`\n有 ${highSimilarityColors.length} 个提取色与品牌色高度匹配 (≥70%)`);
    }

    const lowSimilarityColors = colorsWithBrandMatch.filter(c => c.brandMatch.similarity < 50);
    if (lowSimilarityColors.length > 0) {
      logger.warn(`有 ${lowSimilarityColors.length} 个提取色与品牌色差异较大 (<50%)，建议考虑调整`);
    }

    const contrast = imageUtils.getContrastRatio(colors[0]?.hex || '#000000', '#FFFFFF');
    logger.info(`主色调与白色对比度: ${contrast.toFixed(2)}:1 ${getContrastRating(contrast)}`);

    const outputPath = path.join(projectRoot, 'review', 'palette-analysis.json');
    await fs.writeJson(outputPath, {
      image: path.basename(imagePath),
      colors: colorsWithBrandMatch,
      brandPalette: config.brand.palette,
      extractedAt: new Date().toISOString(),
    }, { spaces: 2 });

    logger.info(`分析结果已保存到: review/palette-analysis.json`);

  } catch (error) {
    spinner.fail('配色提取失败');
    logger.error(error.message);
  }
}

function colorBlock(hex, size = 2) {
  const block = '█'.repeat(size);
  const chalk = require('chalk');
  return chalk.hex(hex).bgHex(hex)(block) + chalk.reset(' ') + hex;
}

async function savePaletteAnalysis(config, projectRoot) {
  const analysis = {
    brand: config.brand,
    analysis: {
      contrast: {
        primaryOnBg: imageUtils.getContrastRatio(config.brand.primaryColor, config.brand.backgroundColor),
        textOnBg: imageUtils.getContrastRatio(config.brand.textColor, config.brand.backgroundColor),
        accentOnBg: imageUtils.getContrastRatio(config.brand.accentColor, config.brand.backgroundColor),
      },
      suggestions: generateSuggestions(config.brand),
    },
    availablePalettes: COLOR_PALETTES,
  };

  const outputPath = path.join(projectRoot, 'review', 'palette-analysis.json');
  await fs.ensureDir(path.dirname(outputPath));
  await fs.writeJson(outputPath, analysis, { spaces: 2 });
}

module.exports = {
  palette,
};

const path = require('path');

const COVER_SIZES = {
  digital: { width: 2480, height: 3508, name: '电子刊封面 (A4 300dpi)', dpi: 300 },
  web: { width: 1240, height: 1754, name: '网页版封面 (72dpi)', dpi: 72 },
  social_square: { width: 1080, height: 1080, name: '社交方图 (1080x1080)', dpi: 72 },
  social_story: { width: 1080, height: 1920, name: '社交故事 (1080x1920)', dpi: 72 },
  print_proof: { width: 2480, height: 3508, name: '打印校样 (含出血)', dpi: 300, bleed: 300 },
  thumbnail: { width: 320, height: 454, name: '缩略图', dpi: 72 },
};

const LAYOUT_TEMPLATES = {
  classic: {
    name: '经典版式',
    titleArea: { x: 0.08, y: 0.05, width: 0.84, height: 0.15 },
    coverImageArea: { x: 0, y: 0.22, width: 1, height: 0.55 },
    barcodeArea: { x: 0.7, y: 0.88, width: 0.25, height: 0.08 },
    issueArea: { x: 0.08, y: 0.88, width: 0.3, height: 0.08 },
  },
  modern: {
    name: '现代版式',
    titleArea: { x: 0.05, y: 0.08, width: 0.9, height: 0.12 },
    coverImageArea: { x: 0, y: 0.22, width: 1, height: 0.58 },
    barcodeArea: { x: 0.72, y: 0.9, width: 0.22, height: 0.06 },
    issueArea: { x: 0.06, y: 0.9, width: 0.4, height: 0.06 },
  },
  minimal: {
    name: '极简版式',
    titleArea: { x: 0.1, y: 0.1, width: 0.8, height: 0.1 },
    coverImageArea: { x: 0.05, y: 0.25, width: 0.9, height: 0.5 },
    barcodeArea: { x: 0.75, y: 0.9, width: 0.2, height: 0.05 },
    issueArea: { x: 0.05, y: 0.9, width: 0.3, height: 0.05 },
  },
  bold: {
    name: '醒目版式',
    titleArea: { x: 0.05, y: 0.03, width: 0.9, height: 0.18 },
    coverImageArea: { x: 0, y: 0.24, width: 1, height: 0.6 },
    barcodeArea: { x: 0.68, y: 0.9, width: 0.27, height: 0.07 },
    issueArea: { x: 0.05, y: 0.9, width: 0.35, height: 0.07 },
  },
};

const FONT_PAIRINGS = [
  {
    id: 'elegant',
    name: '优雅衬线组合',
    title: 'Georgia',
    subtitle: 'Georgia',
    body: 'Arial',
    description: '传统杂志风格，适合时尚、文化类刊物',
  },
  {
    id: 'modern',
    name: '现代无衬线组合',
    title: 'Helvetica',
    subtitle: 'Helvetica',
    body: 'Arial',
    description: '简洁现代，适合科技、商业类刊物',
  },
  {
    id: 'mixed',
    name: '衬线无衬线混搭',
    title: 'Georgia',
    subtitle: 'Arial',
    body: 'Arial',
    description: '标题有质感，正文易读，适合综合类刊物',
  },
  {
    id: 'bold',
    name: '粗体冲击组合',
    title: 'Impact',
    subtitle: 'Arial',
    body: 'Arial',
    description: '视觉冲击力强，适合娱乐、运动类刊物',
  },
];

const TYPE_SCALES = {
  minorSecond: { name: '小音阶 (1.067)', ratio: 1.067 },
  majorSecond: { name: '大调音阶 (1.125)', ratio: 1.125 },
  minorThird: { name: '小三度 (1.2)', ratio: 1.2 },
  majorThird: { name: '大三度 (1.25)', ratio: 1.25 },
  perfectFourth: { name: '完全四度 (1.333)', ratio: 1.333 },
  augmentedFourth: { name: '增四度 (1.414)', ratio: 1.414 },
  perfectFifth: { name: '完全五度 (1.5)', ratio: 1.5 },
  goldenRatio: { name: '黄金比例 (1.618)', ratio: 1.618 },
};

const COLOR_PALETTES = {
  warm: {
    name: '暖色调',
    colors: ['#E63946', '#F1A208', '#F4A261', '#E76F51', '#2A9D8F'],
    mood: '热情、活力、温暖',
  },
  cool: {
    name: '冷色调',
    colors: ['#264653', '#2A9D8F', '#E9C46A', '#F4A261', '#E76F51'],
    mood: '冷静、专业、现代',
  },
  pastel: {
    name: '柔和色',
    colors: ['#FFB5A7', '#FCD5CE', '#F8EDEB', '#F9DCC4', '#FEC89A'],
    mood: '温柔、浪漫、少女感',
  },
  monochrome: {
    name: '单色调',
    colors: ['#000000', '#333333', '#666666', '#999999', '#FFFFFF'],
    mood: '经典、高端、极简',
  },
  earthy: {
    name: '大地色',
    colors: ['#606C38', '#283618', '#FEFAE0', '#DDA15E', '#BC6C25'],
    mood: '自然、质朴、环保',
  },
};

const PROJECT_STRUCTURE = [
  'assets/images',
  'assets/fonts',
  'covers/draft',
  'covers/final',
  'export/social',
  'export/print',
  'export/web',
  'templates',
  'review',
];

const CONFIG_FILENAME = 'cover.config.json';

const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff', '.bmp'];

module.exports = {
  COVER_SIZES,
  LAYOUT_TEMPLATES,
  FONT_PAIRINGS,
  TYPE_SCALES,
  COLOR_PALETTES,
  PROJECT_STRUCTURE,
  CONFIG_FILENAME,
  IMAGE_EXTENSIONS,
};

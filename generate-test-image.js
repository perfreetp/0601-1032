const sharp = require('sharp');
const fs = require('fs-extra');
const path = require('path');

async function createTestImage(outputPath) {
  const width = 2480;
  const height = 3508;
  
  const svgImage = `
    <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="bg-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" style="stop-color:#E63946;stop-opacity:1" />
          <stop offset="50%" style="stop-color:#F1A208;stop-opacity:1" />
          <stop offset="100%" style="stop-color:#2A9D8F;stop-opacity:1" />
        </linearGradient>
      </defs>
      <rect width="100%" height="100%" fill="url(#bg-gradient)"/>
      <text x="50%" y="40%" text-anchor="middle" font-family="Georgia" font-size="120" fill="white" font-weight="bold">
        封面测试
      </text>
      <text x="50%" y="55%" text-anchor="middle" font-family="Arial" font-size="48" fill="white">
        Spring Issue 2024
      </text>
    </svg>
  `;
  
  await fs.ensureDir(path.dirname(outputPath));
  
  await sharp(Buffer.from(svgImage))
    .jpeg({ quality: 90 })
    .toFile(outputPath);
  
  console.log(`测试图片已生成: ${outputPath}`);
}

const outputPath = path.join(__dirname, 'test-project', 'assets', 'images', 'test-cover.jpg');
createTestImage(outputPath).catch(console.error);

const sharp = require('sharp');
const fs = require('fs-extra');
const path = require('path');

async function createTestImages() {
  const testDir = path.join(__dirname, 'test-project', 'covers', 'draft');
  await fs.ensureDir(testDir);

  const images = [
    { name: 'spring-cover.jpg', color1: '#FF6B6B', color2: '#4ECDC4' },
    { name: 'summer-cover.jpg', color1: '#F7DC6F', color2: '#BB8FCE' },
    { name: 'autumn-cover.jpg', color1: '#E67E22', color2: '#D35400' },
  ];

  for (const img of images) {
    const svg = `
      <svg width="2480" height="3508" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" style="stop-color:${img.color1};stop-opacity:1" />
            <stop offset="100%" style="stop-color:${img.color2};stop-opacity:1" />
          </linearGradient>
        </defs>
        <rect width="100%" height="100%" fill="url(#g)"/>
        <text x="50%" y="40%" text-anchor="middle" font-family="Georgia" font-size="140" fill="white" font-weight="bold">
          ${img.name.replace('-cover.jpg', '').toUpperCase()}
        </text>
      </svg>
    `;

    const outputPath = path.join(testDir, img.name);
    await sharp(Buffer.from(svg))
      .jpeg({ quality: 90 })
      .toFile(outputPath);
    
    console.log(`生成: ${img.name}`);
  }
}

createTestImages().catch(console.error);

const sharp = require('sharp');
const fs = require('fs-extra');
const path = require('path');
const { IMAGE_EXTENSIONS } = require('../constants');

class ImageUtils {
  async getImageInfo(filePath) {
    try {
      const metadata = await sharp(filePath).metadata();
      const stats = fs.statSync(filePath);
      
      let sharpness = '未知';
      try {
        const { data, info } = await sharp(filePath)
          .grayscale()
          .normalise()
          .raw()
          .toBuffer({ resolveWithObject: true });
        
        const pixels = data;
        let variance = 0;
        let mean = 0;
        const totalPixels = info.width * info.height;
        
        for (let i = 0; i < totalPixels; i++) {
          mean += pixels[i];
        }
        mean /= totalPixels;
        
        for (let i = 0; i < totalPixels; i++) {
          variance += Math.pow(pixels[i] - mean, 2);
        }
        variance /= totalPixels;
        
        const sharpnessScore = Math.sqrt(variance);
        if (sharpnessScore > 50) sharpness = '清晰';
        else if (sharpnessScore > 30) sharpness = '一般';
        else sharpness = '模糊';
      } catch (e) {
        // ignore sharpness calculation errors
      }
      
      return {
        path: filePath,
        name: path.basename(filePath),
        width: metadata.width,
        height: metadata.height,
        format: metadata.format,
        size: stats.size,
        sizeKB: (stats.size / 1024).toFixed(2),
        sizeMB: (stats.size / (1024 * 1024)).toFixed(2),
        dpi: metadata.density || 72,
        hasAlpha: metadata.hasAlpha || false,
        sharpness,
        aspectRatio: (metadata.width / metadata.height).toFixed(4),
      };
    } catch (error) {
      throw new Error(`读取图片信息失败: ${filePath} - ${error.message}`);
    }
  }

  async extractColors(filePath, colorCount = 5) {
    try {
      const { data, info } = await sharp(filePath)
        .resize(100, 100)
        .raw()
        .toBuffer({ resolveWithObject: true });
      
      const pixels = [];
      for (let i = 0; i < data.length; i += 3) {
        pixels.push([data[i], data[i + 1], data[i + 2]]);
      }
      
      const quantized = this.quantizeColors(pixels, colorCount);
      const sorted = quantized.sort((a, b) => b.count - a.count);
      
      return sorted.map(item => ({
        hex: this.rgbToHex(item.r, item.g, item.b),
        rgb: `rgb(${item.r}, ${item.g}, ${item.b})`,
        percentage: ((item.count / pixels.length) * 100).toFixed(2),
      }));
    } catch (error) {
      throw new Error(`提取配色失败: ${error.message}`);
    }
  }

  quantizeColors(pixels, colorCount) {
    const buckets = {};
    
    pixels.forEach(([r, g, b]) => {
      const qr = Math.min(255, Math.max(0, Math.round(r / 32) * 32));
      const qg = Math.min(255, Math.max(0, Math.round(g / 32) * 32));
      const qb = Math.min(255, Math.max(0, Math.round(b / 32) * 32));
      const key = `${qr},${qg},${qb}`;
      
      if (!buckets[key]) {
        buckets[key] = { r: qr, g: qg, b: qb, count: 0 };
      }
      buckets[key].count++;
    });
    
    const sorted = Object.values(buckets).sort((a, b) => b.count - a.count);
    
    const result = [];
    for (let i = 0; i < Math.min(colorCount, sorted.length); i++) {
      if (sorted[i]) {
        result.push(sorted[i]);
      }
    }
    
    return result;
  }

  rgbToHex(r, g, b) {
    const clamp = (val) => Math.min(255, Math.max(0, Math.round(val)));
    return '#' + [r, g, b].map(x => {
      const clamped = clamp(x);
      const hex = clamped.toString(16).padStart(2, '0');
      return hex;
    }).join('').toUpperCase();
  }

  hexToRgb(hex) {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? {
      r: parseInt(result[1], 16),
      g: parseInt(result[2], 16),
      b: parseInt(result[3], 16),
    } : null;
  }

  getContrastRatio(color1, color2) {
    const rgb1 = this.hexToRgb(color1);
    const rgb2 = this.hexToRgb(color2);
    
    if (!rgb1 || !rgb2) return 0;
    
    const l1 = this.getRelativeLuminance(rgb1);
    const l2 = this.getRelativeLuminance(rgb2);
    
    const lighter = Math.max(l1, l2);
    const darker = Math.min(l1, l2);
    
    return (lighter + 0.05) / (darker + 0.05);
  }

  getRelativeLuminance({ r, g, b }) {
    const [rs, gs, bs] = [r, g, b].map(c => {
      c /= 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
  }

  colorDistance(hex1, hex2) {
    const rgb1 = this.hexToRgb(hex1);
    const rgb2 = this.hexToRgb(hex2);
    
    if (!rgb1 || !rgb2) return Infinity;
    
    const rmean = (rgb1.r + rgb2.r) / 2;
    const r = rgb1.r - rgb2.r;
    const g = rgb1.g - rgb2.g;
    const b = rgb1.b - rgb2.b;
    
    return Math.sqrt(
      (2 + rmean / 256) * r * r +
      4 * g * g +
      (2 + (255 - rmean) / 256) * b * b
    );
  }

  findClosestColor(targetHex, colorPalette) {
    let closest = null;
    let minDistance = Infinity;
    
    colorPalette.forEach(color => {
      const distance = this.colorDistance(targetHex, color.hex || color);
      if (distance < minDistance) {
        minDistance = distance;
        closest = color;
      }
    });
    
    return {
      color: closest,
      distance: minDistance,
      similarity: Math.max(0, Math.round((1 - minDistance / 765) * 100)),
    };
  }

  isImageFile(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    return IMAGE_EXTENSIONS.includes(ext);
  }

  async scanDirectory(dirPath) {
    const results = [];
    
    const scan = async (dir) => {
      const files = await fs.readdir(dir);
      
      for (const file of files) {
        const fullPath = path.join(dir, file);
        const stat = await fs.stat(fullPath);
        
        if (stat.isDirectory()) {
          await scan(fullPath);
        } else if (this.isImageFile(fullPath)) {
          try {
            const info = await this.getImageInfo(fullPath);
            results.push(info);
          } catch (e) {
            // skip unreadable images
          }
        }
      }
    };
    
    if (await fs.pathExists(dirPath)) {
      await scan(dirPath);
    }
    
    return results;
  }

  async resizeImage(inputPath, outputPath, width, height, options = {}) {
    const { fit = 'cover', quality = 80, format = 'jpeg' } = options;
    
    await sharp(inputPath)
      .resize(width, height, { fit })
      .toFormat(format, { quality: parseInt(quality) || 80 })
      .toFile(outputPath);
    
    return outputPath;
  }

  async generatePlaceholder(width, height, color = '#CCCCCC', text = '') {
    const svg = `
      <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
        <rect width="100%" height="100%" fill="${color}"/>
        ${text ? `<text x="50%" y="50%" text-anchor="middle" dy=".3em" fill="#666" font-family="Arial" font-size="${Math.min(width, height) / 10}">${text}</text>` : ''}
      </svg>
    `;
    
    return Buffer.from(svg);
  }
}

module.exports = new ImageUtils();

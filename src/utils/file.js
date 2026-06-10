const fs = require('fs-extra');
const path = require('path');

class FileUtils {
  ensureDir(dirPath) {
    return fs.ensureDir(dirPath);
  }

  exists(filePath) {
    return fs.pathExists(filePath);
  }

  readJson(filePath) {
    return fs.readJson(filePath);
  }

  writeJson(filePath, data, options = {}) {
    return fs.writeJson(filePath, data, { spaces: 2, ...options });
  }

  readFile(filePath, encoding = 'utf8') {
    return fs.readFile(filePath, encoding);
  }

  writeFile(filePath, data) {
    return fs.writeFile(filePath, data);
  }

  copyFile(src, dest) {
    return fs.copy(src, dest);
  }

  listFiles(dirPath, options = {}) {
    const { extensions = null, recursive = true } = options;
    const results = [];

    const scan = async (dir) => {
      const files = await fs.readdir(dir);
      
      for (const file of files) {
        const fullPath = path.join(dir, file);
        const stat = await fs.stat(fullPath);
        
        if (stat.isDirectory() && recursive) {
          await scan(fullPath);
        } else if (stat.isFile()) {
          if (extensions) {
            const ext = path.extname(file).toLowerCase();
            if (extensions.map(e => e.toLowerCase()).includes(ext)) {
              results.push(fullPath);
            }
          } else {
            results.push(fullPath);
          }
        }
      }
    };

    return scan(dirPath).then(() => results);
  }

  getRelativePath(filePath, baseDir) {
    return path.relative(baseDir, filePath);
  }

  formatFileSize(bytes) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }

  sanitizeFilename(name) {
    return name.replace(/[<>:"/\\|?*]/g, '_').replace(/\s+/g, '-');
  }
}

module.exports = new FileUtils();

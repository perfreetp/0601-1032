const fs = require('fs-extra');
const path = require('path');
const { CONFIG_FILENAME } = require('../constants');

class ConfigManager {
  constructor() {
    this.config = null;
    this.projectRoot = null;
  }

  findProjectRoot(startDir = process.cwd()) {
    let currentDir = path.resolve(startDir);
    while (currentDir !== path.parse(currentDir).root) {
      const configPath = path.join(currentDir, CONFIG_FILENAME);
      if (fs.existsSync(configPath)) {
        this.projectRoot = currentDir;
        return currentDir;
      }
      currentDir = path.dirname(currentDir);
    }
    return null;
  }

  load(startDir = process.cwd()) {
    const root = this.findProjectRoot(startDir);
    if (!root) {
      throw new Error('未找到刊期项目配置文件，请先运行 cover init 初始化项目');
    }
    const configPath = path.join(root, CONFIG_FILENAME);
    this.config = fs.readJsonSync(configPath);
    return this.config;
  }

  save(config, projectDir = process.cwd()) {
    const configPath = path.join(projectDir, CONFIG_FILENAME);
    fs.writeJsonSync(configPath, config, { spaces: 2 });
    this.config = config;
    this.projectRoot = projectDir;
    return configPath;
  }

  get() {
    if (!this.config) {
      this.load();
    }
    return this.config;
  }

  update(updates) {
    if (!this.config) {
      this.load();
    }
    this.config = { ...this.config, ...updates };
    this.save(this.config, this.projectRoot);
    return this.config;
  }

  getProjectRoot() {
    if (!this.projectRoot) {
      this.findProjectRoot();
    }
    return this.projectRoot;
  }

  resolvePath(...relativePaths) {
    return path.join(this.getProjectRoot(), ...relativePaths);
  }
}

module.exports = new ConfigManager();

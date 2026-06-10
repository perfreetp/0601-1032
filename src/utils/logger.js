const chalk = require('chalk');

class Logger {
  constructor() {
    this.chalk = chalk;
  }

  info(message) {
    console.log(chalk.blue('ℹ info ') + message);
  }

  success(message) {
    console.log(chalk.green('✓ success ') + message);
  }

  warn(message) {
    console.log(chalk.yellow('⚠ warn ') + message);
  }

  error(message) {
    console.log(chalk.red('✗ error ') + message);
  }

  title(message) {
    console.log('\n' + chalk.bold.cyan('╔══ ' + message + ' ══╗') + '\n');
  }

  section(message) {
    console.log('\n' + chalk.bold.magenta('── ' + message + ' ──') + '\n');
  }

  list(items, prefix = '  • ') {
    items.forEach(item => {
      console.log(chalk.gray(prefix) + item);
    });
  }

  table(data) {
    const Table = require('cli-table3');
    const table = new Table(data);
    console.log(table.toString());
  }

  progress(message) {
    const ora = require('ora');
    return ora(message).start();
  }

  color(hex) {
    return chalk.hex(hex);
  }
}

module.exports = new Logger();

const { Command } = require('commander');
const chalk = require('chalk');

const { init } = require('./commands/init');
const { scan } = require('./commands/scan');
const { layout } = require('./commands/layout');
const { palette } = require('./commands/palette');
const { type: typeCmd } = require('./commands/type');
const { export: exportCmd } = require('./commands/export');
const { review } = require('./commands/review');
const { batch } = require('./commands/batch');

const program = new Command();

program
  .name('cover')
  .description('创意设计平台命令行工具 - 杂志电子刊封面方案整理')
  .version('1.0.0')
  .addHelpText('before', `
${chalk.cyan.bold('╔══════════════════════════════════════════╗')}
${chalk.cyan.bold('║')}   ${chalk.white.bold('Cover CLI - 封面设计命令行工具')}      ${chalk.cyan.bold('║')}
${chalk.cyan.bold('╚══════════════════════════════════════════╝')}
`);

program
  .command('init')
  .description('创建刊期项目，导入品牌色和版式规范')
  .option('-n, --name <name>', '项目名称')
  .option('-d, --dir <dir>', '项目目录', '.')
  .option('-i, --issue <issue>', '刊期编号')
  .option('-t, --theme <theme>', '主题配色: warm/cool/pastel/monochrome/earthy')
  .option('-l, --layout <layout>', '版式模板: classic/modern/minimal/bold')
  .option('-m, --magazine <magazine>', '杂志名称')
  .option('-p, --publisher <publisher>', '出版单位')
  .action(async (options) => {
    try {
      await init(options);
    } catch (error) {
      console.error(chalk.red('\n错误: ') + error.message);
      process.exit(1);
    }
  });

program
  .command('scan')
  .description('扫描图片素材，检查尺寸和清晰度')
  .option('-d, --dir <dir>', '图片目录 (批量模式下为扫描根目录)')
  .option('--min-width <width>', '最低宽度 (px)')
  .option('--min-height <height>', '最低高度 (px)')
  .option('--dpi <dpi>', '目标 DPI')
  .option('--formats <formats>', '允许的图片格式，逗号分隔')
  .option('--max-size <mb>', '最大文件大小 (MB)')
  .option('--sharpness <level>', '最低清晰度: 模糊/一般/清晰')
  .option('--ratio-tolerance <ratio>', '比例容差 (0-1)')
  .option('-b, --batch', '批量扫描多期项目并汇总问题')
  .action(async (options) => {
    try {
      await scan(options);
    } catch (error) {
      console.error(chalk.red('\n错误: ') + error.message);
      process.exit(1);
    }
  });

program
  .command('layout')
  .description('按栏目生成封面网格、标题区和条码区')
  .option('-t, --template <template>', '版式模板: classic/modern/minimal/bold')
  .option('-c, --columns <number>', '网格列数', '3')
  .action(async (options) => {
    try {
      await layout(options);
    } catch (error) {
      console.error(chalk.red('\n错误: ') + error.message);
      process.exit(1);
    }
  });

program
  .command('palette')
  .description('提取配色并给出替换建议')
  .option('-i, --image <image>', '从指定图片提取配色')
  .option('-s, --suggest', '显示推荐配色方案')
  .action(async (options) => {
    try {
      await palette(options);
    } catch (error) {
      console.error(chalk.red('\n错误: ') + error.message);
      process.exit(1);
    }
  });

program
  .command('type')
  .description('预览字体组合、字号层级和行距')
  .option('-p, --preview', '生成字体预览图')
  .option('--pairings', '显示字体组合推荐')
  .option('--scales', '显示字号比例系统')
  .action(async (options) => {
    try {
      await typeCmd(options);
    } catch (error) {
      console.error(chalk.red('\n错误: ') + error.message);
      process.exit(1);
    }
  });

program
  .command('export')
  .description('输出多尺寸封面、社交分享图和打印校样')
  .option('-s, --source <source>', '源文件或目录')
  .option('-f, --formats <formats>', '导出格式: digital,web,social_square,social_story,print_proof,thumbnail,all', 'all')
  .option('-q, --quality <quality>', '图片质量 (1-100)', '85')
  .option('--no-separate-dirs', '不按封面创建独立子目录')
  .action(async (options) => {
    try {
      await exportCmd(options);
    } catch (error) {
      console.error(chalk.red('\n错误: ') + error.message);
      process.exit(1);
    }
  });

program
  .command('review')
  .description('汇总缺图、文字溢出、版权备注和修改清单')
  .option('-o, --output <output>', '输出目录')
  .action(async (options) => {
    try {
      await review(options);
    } catch (error) {
      console.error(chalk.red('\n错误: ') + error.message);
      process.exit(1);
    }
  });

program
  .command('batch')
  .description('批量刊期清单 - 汇总多期项目状态')
  .option('-d, --dir <dir>', '扫描目录', '.')
  .option('-o, --output <output>', '导出汇总 JSON 文件路径')
  .option('-f, --filter <filter>', '过滤: missing-images|no-export|incomplete|problems|active')
  .option('-i, --issue <issue>', '按刊期名称/编号筛选')
  .option('-s, --sort <sort>', '排序: name|issue|status|status-desc|export|images|created', 'name')
  .action(async (options) => {
    try {
      await batch(options);
    } catch (error) {
      console.error(chalk.red('\n错误: ') + error.message);
      process.exit(1);
    }
  });

program
  .addHelpText('after', `
${chalk.yellow.bold('使用示例:')}

  ${chalk.green('# 初始化新项目')}
  cover init --name "春季刊" --issue "2024-03"

  ${chalk.green('# 扫描图片素材 (单期)')}
  cover scan --min-width 1600 --dpi 300

  ${chalk.green('# 批量扫描多期封面项目')}
  cover scan --batch --dir ./magazines

  ${chalk.green('# 生成封面布局')}
  cover layout --template modern

  ${chalk.green('# 从图片提取配色 (含品牌色匹配)')}
  cover palette --image cover-photo.jpg

  ${chalk.green('# 字体预览')}
  cover type --preview

  ${chalk.green('# 导出完整交付包 (含交付说明)')}
  cover export --formats all

  ${chalk.green('# 仅导出电子刊和社交图 (打印校样不计入完成)')}
  cover export --formats digital,social_square,social_story

  ${chalk.green('# 审查封面清单')}
  cover review

  ${chalk.green('# 批量汇总所有项目')}
  cover batch --dir ./magazines

  ${chalk.green('# 仅看缺图项目，按状态排序')}
  cover batch --dir ./magazines --filter missing-images --sort status

  ${chalk.green('# 仅看未真正产出文件的项目')}
  cover batch --dir ./magazines --filter no-export
`);

program.parse(process.argv);

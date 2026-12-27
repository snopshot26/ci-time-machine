import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { Script } from 'node:vm';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const examples = ['release', 'gnss'].map(name => JSON.parse(read('examples/' + name + '.json')));
// Local modules only use single-line named imports and function exports.
const source = ['engine','import','app'].map(file => read('src/' + file + '.mjs')
  .replace(/^import \{[^\n]*\} from [^\n]+;$/gm, '')
  .replace(/^export function /gm, 'function ')).join('\n');
const script = '\nconst examples = ' + JSON.stringify(examples).replaceAll('<','\\u003c') + ';\n' + source;
new Script(script);
if (/<\/script/i.test(script)) throw Error('Unexpected script closing tag');
const html = read('src/index.html')
  .replace('/*STYLE*/', () => read('src/style.css'))
  .replace('/*CODE*/', () => script);
mkdirSync(new URL('docs/', import.meta.url), {recursive:true});
writeFileSync(new URL('docs/index.html', import.meta.url), html);

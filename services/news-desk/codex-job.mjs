import {archive} from './codex-archive.mjs';
import {readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';

const [, , action, dir]=process.argv;
if(!dir||!existsSync(join(dir,'codex.sqlite')))throw Error('Specify the private Codex collector state directory');
const db=archive(dir);
try{
  if(action==='claim')process.stdout.write(db.claim()||'');
  else if(action==='submit'){
    const result=db.submit(JSON.parse(readFileSync(0,'utf8').replace(/^\uFEFF/,'')));
    console.log(JSON.stringify({end:result.end,count:result.ranked.length,completed:result.completed}));
  }else throw Error('Expected claim or submit');
}finally{db.close()}

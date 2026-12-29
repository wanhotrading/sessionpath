// Run under the interactive user's account. Keep prompts off the command line.
import {spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {archive} from './codex-archive.mjs';

const [, ,dir,exe]=process.argv;
if(!dir||!existsSync(join(dir,'codex.sqlite'))||!exe||!isAbsolute(exe))
  throw Error('Expected collector state directory and absolute Codex executable');
process.umask(0o077);
const env={...process.env};
for(const name of Object.keys(env))if(/^(OPENAI_|CODEX_API_|AZURE_OPENAI_)/i.test(name))delete env[name];
const options={env,encoding:'utf8',windowsHide:true,timeout:15000};
const auth=spawnSync(exe,['login','status'],options);
if(auth.status!==0||!/^Logged in using ChatGPT\s*$/im.test(auth.stdout+'\n'+auth.stderr))
  throw Error('ChatGPT login required. No analysis was requested.');
const db=archive(dir);
try{
  // Process the newest hour first. Bound catch-up work after an interruption.
  for(let n=0;n<3;n++){
    const prompt=db.claim();
    if(!prompt)break;
    const cwd=mkdtempSync(join(dir,'analysis-'));
    try{
      const file=join(cwd,'reply.json');
      const run=spawnSync(exe,['exec','--ignore-user-config','--skip-git-repo-check','--ephemeral',
        '--sandbox','read-only','-c','forced_login_method="chatgpt"','-c','features.shell_tool=false',
        '-c','web_search="disabled"','--output-last-message',file,'-'],
        {...options,cwd,timeout:12*60000,input:prompt,stdio:['pipe','ignore','ignore']});
      if(run.status!==0)throw Error('Subscription run unavailable. Retry next cycle.');
      const value=JSON.parse(readFileSync(file,'utf8'));
      const result=db.submit(value);
      console.log(JSON.stringify({end:result.end,count:result.ranked.length,completed:result.completed}));
    }catch{throw Error('No validated result. The lease will expire automatically.')}
    finally{rmSync(cwd,{recursive:true,force:true})}
  }
}finally{db.close()}

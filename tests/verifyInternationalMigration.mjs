// Local Supabase only. Each test and all pending migrations roll back together.
import fs from 'node:fs'
import {spawnSync} from 'node:child_process'
const args=['exec','-i','supabase_db_wave-log','psql','-X','-U','postgres','-d','postgres','-At','-v','ON_ERROR_STOP=1']
const run=sql=>spawnSync('docker',args,{input:sql,encoding:'utf8',maxBuffer:8*1024*1024})
const history=run('select version from supabase_migrations.schema_migrations;')
if(history.status)throw new Error(history.stderr)
const applied=new Set(history.stdout.trim().split('\n'))
const migrations=fs.readdirSync('supabase/migrations').filter(n=>/^\d+_.*\.sql$/.test(n)&&!applied.has(n.split('_')[0])).sort()
const strip=sql=>sql.replace(/^begin;\s*/i,'').replace(/commit;\s*$/i,'')
const ddl=migrations.map(n=>strip(fs.readFileSync('supabase/migrations/'+n,'utf8'))).join('\n')
let failed=false,total=0
for(const name of fs.readdirSync('supabase/tests/database').filter(n=>n.endsWith('.test.sql')&&!n.startsWith('._')).sort()){
  const test=fs.readFileSync('supabase/tests/database/'+name,'utf8').replace(/\bbegin;/i,'').replace(/rollback;\s*$/i,'')
  const result=run('begin;\n'+ddl+'\n'+test+'\nrollback;')
  const lines=result.stdout.split('\n').filter(l=>/^(ok|not ok|#|1\.\.|ROLLBACK)/.test(l))
  console.log(name+'\n'+lines.join('\n'))
  total+=lines.filter(l=>/^ok /.test(l)).length
  if(result.status || /^not ok/m.test(result.stdout)){failed=true;console.error(result.stderr)}
}
console.log('Passed SQL assertions: '+total)
process.exit(failed?1:0)

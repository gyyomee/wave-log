import { createClient } from 'npm:@supabase/supabase-js@2.115.0'
import { createDeletionHandler } from './handler.js'
Deno.serve(createDeletionHandler({
  env:(name:string)=>Deno.env.get(name),
  createClient:(url:string,key:string,options:object)=>createClient(url,key,{...options,global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(15000)})}}),
}))

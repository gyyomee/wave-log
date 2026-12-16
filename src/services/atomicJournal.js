import {authenticatedClient,execute,result,mutationRow,DataAccessError} from './dataAccess.js'
import {equipmentMutationRows} from './equipment.js'
import {resolveSpot,savePlace} from '../journal/suggestions.js'

export async function stageJournalSpot(spots,selectedId,name,place,defaults,newId=()=>crypto.randomUUID()){
  let change=null
  const create=values=>{
    change={action:'create',values}
    return {...values,id:newId()}
  }
  const update=(id,values)=>{
    change={action:'update',values}
    return {...spots.find(row=>row.id===id),...values,id}
  }
  const {spot}=place ? await savePlace(spots,selectedId,place,create,update) :
    await resolveSpot(spots,selectedId,name,values=>create({...values,...defaults}))
  return {spotId:spot.id,change}
}

export function saveAtomicJournal(userId,args){
  return execute(async()=>{
    const auth=await authenticatedClient({pin:true})
    if(auth.userId!==userId)throw new DataAccessError('Account changed.','AUTH_CHANGED')
    const rpc=auth.client.rpc(args.p_draft_id?'finalize_journal_draft':
      Object.hasOwn(args,'p_expected_revision')?'save_surf_journal_v2':'save_surf_journal',args)
    const response=await result(auth.token?rpc.setHeader('Authorization','Bearer '+auth.token):rpc)
    mutationRow(response,{request_id:args.p_request_id},'request_id')
    if(typeof response.replayed!=='boolean')throw new DataAccessError('Journal write not confirmed.','MUTATION_UNCONFIRMED')
    if(response.deleted===true && response.replayed && response.session_id===args.p_session_id)
      return {deleted:args.p_session_id,replayed:true}
    const session=mutationRow(response.session,{id:args.p_session_id,user_id:userId})
    const spot=mutationRow(response.spot,{id:session.spot_id,user_id:userId})
    if(!response.replayed && (session.spot_id!==args.p_session.spot_id || session.notes!==args.p_session.notes ||
      session.board_name!==args.p_session.board_name))throw new DataAccessError('Unexpected journal values.','MUTATION_UNCONFIRMED')
    const conditions=response.conditions===null && (response.replayed||args.p_conditions===null)?null:
      mutationRow(response.conditions,{session_id:session.id},'session_id')
    const equipment=response.replayed?[]:equipmentMutationRows(response.equipment,userId,args.p_board,args.p_wetsuit)
    return {session:{...session,spot,conditions},spot,equipment,replayed:response.replayed}
  })
}

export function journalWriteRejected(error){
  const code=error?.code??''
  return /^(22|23)[0-9A-Z]{3}$/.test(code) ||
    ['42501','PWL01','PWL02','PWL03','PWL04','PWL05','PGRST202','42883'].includes(code)
}

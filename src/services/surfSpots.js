import { authenticatedClient, execute, pickFields, result, mutationRow, DataAccessError } from './dataAccess.js'

const fields = ['name', 'region', 'country', 'latitude', 'longitude', 'country_code', 'country_name', 'timezone', 'search_provider', 'external_place_id']

export function listSpots() {
  return execute(async () => {
    const { client, userId } = await authenticatedClient()
    return result(client.from('surf_spots').select('*').eq('user_id', userId).order('name').order('id'))
  })
}

export function createSpot(input) {
  return execute(async () => {
    const values = pickFields(input, fields)
    const { client, userId } = await authenticatedClient()
    return mutationRow(await result(client.from('surf_spots').insert({ ...values, user_id: userId }).select().single()),{user_id:userId})
  })
}

export function updateSpot(id, input) {
  return execute(async () => {
    const values = pickFields(input, fields)
    const { client, userId } = await authenticatedClient()
    return mutationRow(await result(client.from('surf_spots').update(values).eq('id', id).eq('user_id', userId).select().single()),{id,user_id:userId})
  })
}

export function deleteSpot(id) {
  return execute(async () => {
    const { client, userId } = await authenticatedClient()
    const rows=await result(client.from('surf_spots').delete().eq('id', id).eq('user_id', userId).select('id'))
    if(!Array.isArray(rows)||rows.length!==1)throw new DataAccessError('Spot deletion not confirmed.','MUTATION_UNCONFIRMED')
    return mutationRow(rows[0],{id})
  })
}

import assert from 'node:assert/strict'
import test from 'node:test'
import {retryMetadata} from '../src/offline/retry.js'
import {DRAFT_LIFETIME} from '../src/offline/store.js'

test('temporary errors back off with jitter, with a bounded delay', () => {
  const first=retryMetadata({attempts:0},new Error(),10000,()=>0)
  assert.equal(first.state,'retry')
  assert.equal(first.next,11875)
  const paused=retryMetadata({attempts:20},new Error(),10000,()=>1)
  assert.equal(paused.next,310000)
  assert.equal(paused.state,'paused')
  assert.equal(retryMetadata({attempts:7},{code:'session_not_found'}).state,'paused')
})

test('auth pauses; expired and changed cloud drafts need review', () => {
  for(const code of ['AUTH_CHANGED','session_not_found','UNAUTHENTICATED'])
    assert.equal(retryMetadata({attempts:0},{code}).state,'auth')
  for(const code of ['PWL01','PWL02','PWL04','PWL05','23514'])
    assert.equal(retryMetadata({attempts:0},{code}).state,'action')
  assert.equal(DRAFT_LIFETIME,168*60*60*1000)
})

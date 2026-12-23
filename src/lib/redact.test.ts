import {describe, expect, test} from 'bun:test'

import {Redact} from './redact.ts'

const key = 'sk-ant-api03-Zx9_abcDEF-123456789'
const token = 'ghs_16C7e42F292c6912E7710c838347Ae178B4a'

describe('Redact.text', () => {
  test('redacts each secret wherever the text holds it', () => {
    const text = `ANTHROPIC_API_KEY=${key}\nGITHUB_TOKEN=${token}\npassword hunter2-correct`
    const out = Redact.text({text, secrets: ['hunter2-correct', key, token]})
    expect(out).toBe(
      'ANTHROPIC_API_KEY=[redacted]\nGITHUB_TOKEN=[redacted]\npassword [redacted]'
    )
  })

  test('leaves nothing of a longer secret that holds a shorter one', () => {
    const out = Redact.text({
      text: 'password=outer-inner-secret-tail',
      secrets: ['inner-secret', 'outer-inner-secret-tail'],
    })
    expect(out).toBe('password=[redacted]')
  })

  test('redacts a token that looks like a credential, also when no secret named it', () => {
    const jwt =
      'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJyZXBvOnRlcnpvLWFpIn0.c2lnbmF0dXJlLXZhbHVl'
    const others = [
      'sk-ant-oat01-another_KEY-value',
      'ghp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      'github_pat_11ABCDEFG0123456789_abcdefghijklmnop',
      jwt,
      'AKIAIOSFODNN7EXAMPLE',
      'AIzaSyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q',
      'npm_abcdefghijklmnopqrstuvwxyz0123456789',
    ]
    const out = Redact.text({text: `read: ${others.join(' ')}`, secrets: []})
    expect(out).toBe(`read: ${others.map(() => '[redacted]').join(' ')}`)
  })

  test('keeps a value too short to be a secret, so ordinary words survive', () => {
    const out = Redact.text({text: 'flag=true, word=main', secrets: ['true']})
    expect(out).toBe('flag=true, word=main')
  })
})

describe('Redact.secrets', () => {
  test('takes the values of variables whose names mark them as secrets', () => {
    const secrets = Redact.secrets({
      ANTHROPIC_API_KEY: key,
      GITHUB_TOKEN: token,
      DB_PASSWORD: 'hunter2-correct',
      HAS_API_KEY: 'true',
      HOME: '/Users/someone',
      EMPTY_SECRET: undefined,
    })
    expect(secrets.toSorted()).toEqual(
      [key, token, 'hunter2-correct'].toSorted()
    )
  })
})

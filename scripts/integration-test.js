/**
 * Script de testes de integração — Régis Backend
 * Uso: node scripts/integration-test.js
 * Requer: .env com JWT_SECRET e um usuário admin cadastrado
 */

const BASE_URL = process.env.API_URL || 'http://localhost:3000'
const ADMIN_EMAIL = process.env.TEST_ADMIN_EMAIL || 'admin@regis.com'
const ADMIN_PASS = process.env.TEST_ADMIN_PASS || 'admin123'

let jwt = null
let results = { passed: 0, failed: 0, errors: [] }

async function req(method, path, body, auth = true) {
  const headers = { 'Content-Type': 'application/json' }
  if (auth && jwt) headers['Authorization'] = `Bearer ${jwt}`
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: res.status, data: await res.json().catch(() => ({})) }
}

function test(name, fn) {
  return fn().then(() => {
    results.passed++
    console.log(`  ✅ ${name}`)
  }).catch(err => {
    results.failed++
    results.errors.push({ name, error: err.message })
    console.log(`  ❌ ${name}: ${err.message}`)
  })
}

function assert(condition, msg) {
  if (!condition) throw new Error(msg)
}

async function run() {
  console.log(`\n🔧 Régis Backend — Integration Tests`)
  console.log(`   URL: ${BASE_URL}\n`)

  // ─── AUTH ───────────────────────────────────────────────────────────────────
  console.log('📦 Auth')

  await test('GET /health retorna 200', async () => {
    const r = await req('GET', '/health', null, false)
    assert(r.status === 200, `Esperado 200, recebeu ${r.status}`)
  })

  await test('POST /api/auth/login com credenciais válidas', async () => {
    const r = await req('POST', '/api/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASS }, false)
    assert(r.status === 200, `Esperado 200, recebeu ${r.status}: ${JSON.stringify(r.data)}`)
    assert(r.data.token, 'Token não retornado')
    jwt = r.data.token
  })

  await test('POST /api/auth/login com credenciais inválidas retorna 401', async () => {
    const r = await req('POST', '/api/auth/login', { email: 'x@x.com', password: 'wrong' }, false)
    assert(r.status === 401, `Esperado 401, recebeu ${r.status}`)
  })

  // ─── PROFILE ────────────────────────────────────────────────────────────────
  console.log('\n📦 Profile')

  await test('GET /api/profile retorna perfil do usuário', async () => {
    const r = await req('GET', '/api/profile')
    assert(r.status === 200, `Esperado 200, recebeu ${r.status}`)
    assert(r.data.id, 'id não retornado')
  })

  // ─── TRANSACTIONS ────────────────────────────────────────────────────────────
  console.log('\n📦 Transactions')

  let txId = null

  await test('POST /api/transactions cria transação válida', async () => {
    const r = await req('POST', '/api/transactions', {
      tipo: 'saida',
      valor: 19.90,
      descricao: 'Teste integração',
      categoria: 'Alimentação',
      date: new Date().toISOString(),
    })
    assert(r.status === 201, `Esperado 201, recebeu ${r.status}: ${JSON.stringify(r.data)}`)
    assert(r.data.id, 'id não retornado')
    txId = r.data.id
  })

  await test('GET /api/transactions lista transações', async () => {
    const r = await req('GET', '/api/transactions')
    assert(r.status === 200, `Esperado 200, recebeu ${r.status}`)
    assert(Array.isArray(r.data), 'Resposta não é array')
  })

  await test('POST /api/transactions rejeita valor zero', async () => {
    const r = await req('POST', '/api/transactions', {
      tipo: 'saida', valor: 0, descricao: 'Zero', categoria: 'Alimentação', date: new Date().toISOString(),
    })
    assert(r.status === 400, `Esperado 400, recebeu ${r.status}`)
  })

  await test('DELETE /api/transactions/:id remove transação criada', async () => {
    if (!txId) throw new Error('txId não definido (teste anterior falhou)')
    const r = await req('DELETE', `/api/transactions/${txId}`)
    assert(r.status === 200, `Esperado 200, recebeu ${r.status}`)
  })

  // ─── REMINDERS ──────────────────────────────────────────────────────────────
  console.log('\n📦 Reminders')

  let remId = null

  await test('POST /api/reminders cria lembrete', async () => {
    const futureDate = new Date()
    futureDate.setDate(futureDate.getDate() + 7)
    const r = await req('POST', '/api/reminders', {
      descricao: 'Conta de teste',
      valor: 100,
      data_vencimento: futureDate.toISOString(),
    })
    assert(r.status === 201, `Esperado 201, recebeu ${r.status}: ${JSON.stringify(r.data)}`)
    remId = r.data.id
  })

  await test('GET /api/reminders lista lembretes', async () => {
    const r = await req('GET', '/api/reminders')
    assert(r.status === 200, `Esperado 200, recebeu ${r.status}`)
    assert(Array.isArray(r.data), 'Resposta não é array')
  })

  await test('DELETE /api/reminders/:id remove lembrete', async () => {
    if (!remId) throw new Error('remId não definido')
    const r = await req('DELETE', `/api/reminders/${remId}`)
    assert(r.status === 200, `Esperado 200, recebeu ${r.status}`)
  })

  // ─── DASHBOARD ──────────────────────────────────────────────────────────────
  console.log('\n📦 Dashboard')

  await test('GET /api/dashboard retorna dados agregados', async () => {
    const r = await req('GET', '/api/dashboard')
    assert(r.status === 200, `Esperado 200, recebeu ${r.status}`)
    assert(r.data.saldo !== undefined, 'saldo não retornado')
  })

  // ─── BUDGETS ────────────────────────────────────────────────────────────────
  console.log('\n📦 Budgets')

  await test('GET /api/budgets lista orçamentos', async () => {
    const r = await req('GET', '/api/budgets')
    assert([200, 404].includes(r.status), `Esperado 200/404, recebeu ${r.status}`)
  })

  await test('POST /api/budgets cria orçamento', async () => {
    const r = await req('POST', '/api/budgets', {
      categoria: 'Alimentação',
      limite: 500,
      mes: new Date().getMonth() + 1,
      ano: new Date().getFullYear(),
    })
    assert([200, 201].includes(r.status), `Esperado 200/201, recebeu ${r.status}: ${JSON.stringify(r.data)}`)
  })

  // ─── ANALYTICS ──────────────────────────────────────────────────────────────
  console.log('\n📦 Analytics')

  for (const endpoint of ['/api/analytics/trends', '/api/analytics/anomalies', '/api/analytics/recommendations', '/api/analytics/monthly-comparison']) {
    await test(`GET ${endpoint}`, async () => {
      const r = await req('GET', endpoint)
      assert(r.status === 200, `Esperado 200, recebeu ${r.status}`)
    })
  }

  // ─── EXPORT ─────────────────────────────────────────────────────────────────
  console.log('\n📦 Export')

  await test('GET /api/export/csv retorna CSV', async () => {
    const headers = { Authorization: `Bearer ${jwt}` }
    const res = await fetch(`${BASE_URL}/api/export/csv`, { headers })
    assert(res.status === 200, `Esperado 200, recebeu ${res.status}`)
    const ct = res.headers.get('content-type') || ''
    assert(ct.includes('csv') || ct.includes('text'), `Content-Type inesperado: ${ct}`)
  })

  await test('GET /api/export/pdf retorna HTML', async () => {
    const headers = { Authorization: `Bearer ${jwt}` }
    const res = await fetch(`${BASE_URL}/api/export/pdf`, { headers })
    assert(res.status === 200, `Esperado 200, recebeu ${res.status}`)
  })

  // ─── CALENDAR ───────────────────────────────────────────────────────────────
  console.log('\n📦 Calendar')

  await test('GET /api/calendar/status retorna status OAuth', async () => {
    const r = await req('GET', '/api/calendar/status')
    assert(r.status === 200, `Esperado 200, recebeu ${r.status}`)
    assert(r.data.connected !== undefined, 'connected não retornado')
  })

  await test('GET /api/calendar/auth-url retorna URL Google', async () => {
    const r = await req('GET', '/api/calendar/auth-url')
    assert(r.status === 200, `Esperado 200, recebeu ${r.status}`)
    assert(r.data.url, 'url não retornado')
  })

  // ─── ACCOUNTS ───────────────────────────────────────────────────────────────
  console.log('\n📦 Accounts')

  let accId = null

  await test('GET /api/accounts lista contas', async () => {
    const r = await req('GET', '/api/accounts')
    assert(r.status === 200, `Esperado 200, recebeu ${r.status}`)
    assert(Array.isArray(r.data), 'Não é array')
  })

  await test('POST /api/accounts cria conta', async () => {
    const r = await req('POST', '/api/accounts', {
      name: 'Conta Teste', type: 'personal', icon: '💰', color: '#3B82F6',
    })
    assert([200, 201].includes(r.status), `Esperado 201, recebeu ${r.status}: ${JSON.stringify(r.data)}`)
    accId = r.data?.id
  })

  await test('DELETE /api/accounts/:id remove conta sem transações', async () => {
    if (!accId) throw new Error('accId não definido')
    const r = await req('DELETE', `/api/accounts/${accId}`)
    assert([200, 400].includes(r.status), `Esperado 200/400, recebeu ${r.status}`)
  })

  // ─── ADMIN ──────────────────────────────────────────────────────────────────
  console.log('\n📦 Admin')

  await test('GET /api/admin/users retorna lista de usuários', async () => {
    const r = await req('GET', '/api/admin/users')
    assert(r.status === 200, `Esperado 200, recebeu ${r.status}`)
  })

  await test('GET /api/admin/metrics retorna métricas', async () => {
    const r = await req('GET', '/api/admin/metrics')
    assert(r.status === 200, `Esperado 200, recebeu ${r.status}`)
  })

  await test('GET /api/admin/logs retorna logs', async () => {
    const r = await req('GET', '/api/admin/logs')
    assert(r.status === 200, `Esperado 200, recebeu ${r.status}`)
  })

  await test('GET /api/admin/configs retorna configurações', async () => {
    const r = await req('GET', '/api/admin/configs')
    assert(r.status === 200, `Esperado 200, recebeu ${r.status}`)
  })

  // ─── RESULTADO ──────────────────────────────────────────────────────────────
  const total = results.passed + results.failed
  console.log(`\n${'─'.repeat(50)}`)
  console.log(`  ✅ Passaram: ${results.passed}/${total}`)
  if (results.failed > 0) {
    console.log(`  ❌ Falharam: ${results.failed}/${total}`)
    console.log('\n  Detalhes:')
    results.errors.forEach(e => console.log(`    • ${e.name}: ${e.error}`))
  }
  console.log()
  process.exit(results.failed > 0 ? 1 : 0)
}

run().catch(err => {
  console.error('Erro fatal:', err)
  process.exit(1)
})

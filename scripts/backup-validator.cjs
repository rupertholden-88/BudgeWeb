// Compile BudgetData at build time so nested records stay in step with the app.
// Only the standalone validation function ships to browsers.
const { createGenerator } = require('ts-json-schema-generator')
const Ajv = require('ajv')
const standalone = require('ajv/dist/standalone').default
const schema = createGenerator({
  path: 'src/lib/models.ts', tsconfig: 'tsconfig.json', type: 'BudgetData',
  skipTypeCheck: true, additionalProperties: true, jsDoc: 'none',
}).createSchema('BudgetData')
const ajv = new Ajv({code: {source: true}, ownProperties: true})
const validate = ajv.compile(schema)
require('node:fs').writeFileSync('src/lib/validateBudget.js', standalone(ajv, validate))

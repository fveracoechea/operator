import type {Context, Rule} from '@oxlint/plugins'

const POINTER = 'See the `no-comments` skill, section `Directives`.'

type Directive = ReturnType<
  Context['sourceCode']['getDisableDirectives']
>['directives'][number]

/**
 * The rule ids a directive names. oxlint reads a reason only after dashes
 * with a space on each side, so `--why` lands in the list as a token.
 */
function rulesOf(directive: Directive) {
  return directive.value
    .split(/[\s,]+/u)
    .filter(rule => rule !== '' && !rule.startsWith('-'))
}

/** The directive as written, `oxlint-` or `eslint-`, with a reason. */
function withReason(directive: Directive, rules: string[]) {
  const prefix = directive.node.value.trimStart().startsWith('eslint-')
    ? 'eslint'
    : 'oxlint'
  const body = `${prefix}-${directive.type} ${rules.join(', ')} -- <reason>`
  return directive.node.type === 'Line' ? `// ${body}` : `/* ${body} */`
}

/**
 * A disable that names no rule is `unicorn/no-abusive-eslint-disable`'s
 * job, so this rule reads only a disable that names an operator rule.
 */
export const disableReason: Rule = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Give every comment that turns off an operator rule a reason after `--`.',
    },
    messages: {
      missing: `Write why the rule does not apply here, after \`--\`: \`{{form}}\`. An operator rule keeps a team convention, and a reviewer must see why this place is an exception. ${POINTER}`,
    },
    schema: [],
  },
  create(context) {
    return {
      Program() {
        for (const directive of context.sourceCode.getDisableDirectives()
          .directives) {
          const rules = rulesOf(directive)
          const disablesOperatorRule =
            directive.type !== 'enable' &&
            rules.some(rule => rule.startsWith('operator/'))
          if (disablesOperatorRule && directive.justification === '')
            context.report({
              loc: directive.node.loc,
              messageId: 'missing',
              data: {form: withReason(directive, rules)},
            })
        }
      },
    }
  },
}

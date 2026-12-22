import {Schema} from 'effect'

export const PositiveInt = Schema.Int.check(Schema.isGreaterThan(0))

export const Text = Schema.Trim.check(Schema.isNonEmpty())

export const NonEmpty = Schema.String.check(Schema.isNonEmpty())

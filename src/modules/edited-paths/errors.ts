import {Schema} from 'effect'

export class MalformedEdit extends Schema.TaggedError<MalformedEdit>()(
  'EditedPaths.MalformedEdit',
  {
    tool: Schema.String,
    reason: Schema.String,
  }
) {
  override get message() {
    return `${this.tool} arguments are not the shape operator supports: ${this.reason}`
  }
}

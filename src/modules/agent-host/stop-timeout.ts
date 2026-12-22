import type {Duration} from 'effect'

import {Context} from 'effect'

/** How long a timed-out session may take to stop before its run gives up on it. */
export const StopTimeout = Context.Reference<Duration.Input>(
  'operator/modules/agent-host/StopTimeout',
  {defaultValue: () => '30 seconds'}
)

import config from './preview.config.mjs'

// Cold-start acceptance fixture: the first customer has no existing scenario.
export default {
  ...config,
  viewportBound: true,
  state: { ...config.state, customers: [], cases: [], documents: [], actionLog: [] }
}

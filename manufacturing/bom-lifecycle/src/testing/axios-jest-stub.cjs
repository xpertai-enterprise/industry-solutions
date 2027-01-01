const fn = () => {
  throw new Error('Network disabled in unit tests')
}

const axiosStub = Object.assign(fn, {
  create: () => ({
    get: fn,
    post: fn,
    put: fn,
    patch: fn,
    delete: fn,
    request: fn,
    interceptors: {
      request: { use: () => {} },
      response: { use: () => {} }
    }
  }),
  default: null,
  isAxiosError: () => false
})

axiosStub.default = axiosStub
module.exports = axiosStub

// @sillplate/auth 가 쓰는 Better Auth 는 선택적 peer 가 많다. pnpm 은 그 가운데 이 저장소의 개발 의존성에 있는 것을 찾아
// 운영 의존성으로 넣는다. 그대로 두면 서버 이미지에 vitest, jsdom, rolldown, react-dom 이 든다(110MB). 여기 적은 둘만 쓴다.
const USED = ['@opentelemetry/api', 'kysely']

module.exports = {
  hooks: {
    readPackage(pkg) {
      if (pkg.name !== 'better-auth' && !pkg.name?.startsWith('@better-auth/')) return pkg
      for (const name of Object.keys(pkg.peerDependenciesMeta ?? {})) {
        if (USED.includes(name)) continue
        delete pkg.peerDependencies[name]
        delete pkg.peerDependenciesMeta[name]
      }
      return pkg
    },
  },
}

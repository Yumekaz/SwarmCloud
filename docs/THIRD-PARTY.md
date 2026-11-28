# Third-party code and release notices

The repository license covers first-party SwarmCloud code. Preserve the following notices and source references when packaging a release.

| Component | Reuse and terms |
| --- | --- |
| Wasimoff | The MIT broker and browser provider come from the pinned upstream commit. The setup compiles the broker and includes the upstream license with the generated provider assets. [Pinned source](https://github.com/wasimoff/wasimoff/tree/e6c01d2afd2b7c5527d0e966f1be72aaf9f68581) |
| Wasimoff reference-route fixture | The upstream application includes Burkardt city data with LGPL terms. The prepared provider includes the fixture's notice. Keep the source and dataset attribution alongside the hash-pinned binary. Review applicable corresponding-source and redistribution requirements before publishing any hosted or prebuilt bundle that distributes the fixture. [Upstream fixture](https://github.com/wasimoff/wasimoff/tree/e6c01d2afd2b7c5527d0e966f1be72aaf9f68581/wasi-apps/travelling_salesman) |
| WASMHive ray example | The adapted tracer retains the upstream MIT notice, including in the prepared provider assets. [Adaptation and notice](RAY-TRACING.md#upstream-reuse) |
| NOA and Babylon.js | The viewport uses NOA under MIT and Babylon.js under Apache 2.0. Both pinned packages have checked-in license copies served by the app. [NOA](../frontend/public/noa-engine-license.txt) · [Babylon.js](../frontend/public/babylon-js-license.txt) |
| D3, Radix, Next.js, React and other npm packages | Package and transitive versions come from the lockfile. Preserve each shipped dependency's applicable terms. D3's notices are already served by the app. [Package lock](../package-lock.json) · [D3 notices](../frontend/public/third-party-notices.txt) |
| Fontsource fonts | Bodoni Moda, Cormorant Garamond and DM Sans use the SIL Open Font License. The browser serves their bundled WOFF2 files and [font notices](../frontend/public/font-licenses.txt). |
| fflate | The gateway uses this MIT-licensed package to export completed workloads as ZIP files. npm installs the pinned dependency and its license from the lockfile. [Source](https://github.com/101arrowz/fflate) |

For a release bundle, inventory the assets actually shipped, including generated provider dependencies and native broker dependencies. Keep their applicable notices with the bundle. The first-party MIT license leaves the underlying upstream terms in force.

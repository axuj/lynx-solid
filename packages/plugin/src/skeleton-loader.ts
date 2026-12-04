/**
 * skeleton-loader — compiles every background module through the fork dom
 * pipeline (`compileDomModule`), producing the BG module code that registers
 * templates + instance refs instead of building trees.
 *
 * There is exactly one JSX compiler in this repo — every module (entry or
 * component) goes through the same fork dom path. The extracted
 * `createCode` functions do NOT ship here: they are left on
 * `module.buildInfo` and the MT template injector writes them into the
 * main-thread asset once per bundle (see `mt-template-injection.ts`).
 */

import type { LoaderContext } from '@rspack/core'
import type { MtTemplateRecord } from './mt-template-build-info'
import { compileDomModuleCached } from '@lynx-solid/compiler'
import { MT_TEMPLATES_BUILD_INFO } from './mt-template-build-info'

export default function skeletonLoader(
  this: LoaderContext,
  source: string,
): string {
  const result = compileDomModuleCached(source, {
    filename: this.resourcePath,
  })

  const buildInfo = this._module?.buildInfo

  if (result.templates.length > 0) {
    if (!buildInfo) {
      // Without buildInfo the templates cannot reach the MT. Fail instead of
      // shipping a background bundle whose INSTANTIATE will never resolve.
      this.emitError(new Error(
        `[skeleton-loader] ${this.resourcePath}: rspack did not expose `
        + 'module.buildInfo; main-thread template injection is unavailable',
      ))
    }
    else {
      const records: MtTemplateRecord[] = result.templates.map(template => ({
        id: template.id,
        createCode: template.createCode,
        resourcePath: this.resourcePath,
      }))
      buildInfo[MT_TEMPLATES_BUILD_INFO] = records
    }
  }
  else if (buildInfo) {
    // Watch rebuilds reuse the module object; clear a payload from the
    // previous version so a removed component stops registering.
    delete buildInfo[MT_TEMPLATES_BUILD_INFO]
  }

  return result.code
}

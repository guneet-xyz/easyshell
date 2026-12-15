/** Registry project that holds every problem testcase image. */
export const PROBLEM_IMAGE_PROJECT = "easyshell-problems"

/**
 * Image name for a problem testcase, e.g. `easyshell-problems/list-files-1`.
 * Images are built and tagged locally under this name. Releases publish them
 * as `cr.guneet.dev/<name>:latest`; the runner prefixes the name with its
 * `DOCKER_REGISTRY`.
 */
export function problemImageName(
  problemSlug: string,
  testcaseId: number | string,
): string {
  return `${PROBLEM_IMAGE_PROJECT}/${problemSlug}-${testcaseId}`
}

/**
 * Image name for a problem testcase's isolated sidecar container, e.g.
 * `easyshell-problems/get-it-curl-1-sidecar`. Built alongside the learner
 * testcase image when the problem declares a custom sidecar build hook or
 * `Dockerfile.sidecar`, and published as `cr.guneet.dev/<name>:latest`.
 */
export function problemSidecarImageName(
  problemSlug: string,
  testcaseId: number | string,
): string {
  return `${PROBLEM_IMAGE_PROJECT}/${problemSlug}-${testcaseId}-sidecar`
}

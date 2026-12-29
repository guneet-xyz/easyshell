import type { EvaluateLiveSessionResponse } from "@/lib/server/actions/evaluate-live-session"

type LiveCheckError = Extract<EvaluateLiveSessionResponse, { status: "error" }>

/** What to tell the learner. Without a response, the request itself failed. */
export function describeLiveCheckError(response?: LiveCheckError): {
  title: string
  description: string
} {
  const title = "Your work couldn't be checked"
  switch (response?.type) {
    case "exam_ended":
      return { title: "Exam has ended", description: response.message }
    case "not_authenticated":
    case "invalid_session":
    case "forbidden":
      return { title, description: response.message }
    case "not_found":
    case "session_not_running":
      return {
        title,
        description:
          "This terminal has ended. That doesn't mean your work is wrong. Start a new terminal and try again.",
      }
    default:
      return {
        title,
        description:
          "This wasn't your fault: something went wrong on our side. Please try again.",
      }
  }
}

/**
 * How long after an exam its answers can still be graded. Then the score is
 * final, and tasks with an answer that easyshell couldn't grade are left out.
 * Long enough for a runner to come back after a short power cut.
 */
export const EXAM_GRADING_LIMIT_MS = 30 * 60 * 1000

/**
 * `verification.identifier` of the row that links a submission to the exam
 * question it answers starts with this, followed by the submission's ID.
 */
export const EXAM_ANSWER_LINK_PREFIX = "exam-answer:"

/**
 * How often the coordinator tries a testcase before it fails. The website doesn't
 * see `MAX_ATTEMPTS`, so its limit on waiting testcases assumes this default.
 */
export const DEFAULT_MAX_ATTEMPTS = 3

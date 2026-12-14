import { FaCircleCheck } from "react-icons/fa6"
import { GrInProgress } from "react-icons/gr"
import { IoIosCheckmarkCircleOutline } from "react-icons/io"
import { TbCircleDotted, TbProgress } from "react-icons/tb"

import { cn } from "@/lib/utils"

import { EasyTooltip } from "./ui/tooltip"

function ProblemSolvedWithTooltip() {
  return (
    <EasyTooltip tip="Solved">
      <div>
        <FaCircleCheck className="text-emerald-600 dark:text-green-500" />
      </div>
    </EasyTooltip>
  )
}

function ProblemAttemptedWithTooltip() {
  return (
    <EasyTooltip tip="Attempted">
      <div>
        <GrInProgress className="text-amber-600 dark:text-yellow-500" />
      </div>
    </EasyTooltip>
  )
}

function ProblemSolvedWithoutTooltip() {
  return (
    <FaCircleCheck className="inline text-emerald-600 dark:text-green-500" />
  )
}

function ProblemAttemptedWithoutTooltip() {
  return <GrInProgress className="inline text-amber-600 dark:text-yellow-500" />
}

export function ProblemStatus({
  status,
  tooltip = true,
}: {
  status?: "attempted" | "solved"
  tooltip?: boolean
}) {
  if (tooltip) {
    if (status === "attempted") return <ProblemAttemptedWithTooltip />
    if (status === "solved") return <ProblemSolvedWithTooltip />
  }

  if (status === "attempted") return <ProblemAttemptedWithoutTooltip />
  if (status === "solved") return <ProblemSolvedWithoutTooltip />

  return null
}

export function ProblemDifficulty({
  difficulty,
}: {
  difficulty: "easy" | "medium" | "hard"
}) {
  return (
    <span
      className={cn("text-xs lg:text-sm", {
        "text-emerald-700 dark:text-green-500 gruvbox:text-emerald-400":
          difficulty === "easy",
        "text-amber-700 dark:text-yellow-500 gruvbox:text-amber-400":
          difficulty === "medium",
        "text-rose-700 dark:text-red-500 gruvbox:text-rose-400":
          difficulty === "hard",
      })}
    >
      {difficulty}
    </span>
  )
}

function AlternativeProblemSolvedWithoutTooltip({
  className,
}: {
  className?: string
}) {
  return <IoIosCheckmarkCircleOutline className={cn("text-2xl", className)} />
}

function AlternativeProblemSolvedWithTooltip({
  className,
}: {
  className?: string
}) {
  return (
    <EasyTooltip tip="Solved">
      <div>
        <AlternativeProblemSolvedWithoutTooltip className={className} />
      </div>
    </EasyTooltip>
  )
}

function AlternativeProblemAttemptedWithoutTooltip({
  className,
}: {
  className?: string
}) {
  return <TbProgress className={cn("text-2xl", className)} />
}

function AlternativeProblemAttemptedWithTooltip({
  className,
}: {
  className?: string
}) {
  return (
    <EasyTooltip tip="Attempted">
      <div>
        <AlternativeProblemAttemptedWithoutTooltip className={className} />
      </div>
    </EasyTooltip>
  )
}

function AlternativeProblemNotAttemptedWithoutTooltip({
  className,
}: {
  className?: string
}) {
  return <TbCircleDotted className={cn("text-2xl", className)} />
}

function AlternativeProblemNotAttemptedWithTooltip({
  className,
}: {
  className?: string
}) {
  return (
    <EasyTooltip tip="Not Attempted">
      <div>
        <AlternativeProblemNotAttemptedWithoutTooltip className={className} />
      </div>
    </EasyTooltip>
  )
}

export function AlternativeProblemStatus({
  status,
  className,
  showTooltip = false,
  showNotAttempted = false,
}: {
  status?: "attempted" | "solved"
  className?: string
  showTooltip?: boolean
  showNotAttempted?: boolean
}) {
  if (showTooltip) {
    if (status === "solved")
      return <AlternativeProblemSolvedWithTooltip className={className} />
    if (status === "attempted")
      return <AlternativeProblemAttemptedWithTooltip className={className} />
    if (showNotAttempted)
      return <AlternativeProblemNotAttemptedWithTooltip className={className} />
    return null
  }
  if (status === "solved")
    return <AlternativeProblemSolvedWithoutTooltip className={className} />
  if (status === "attempted")
    return <AlternativeProblemAttemptedWithoutTooltip className={className} />
  if (showNotAttempted)
    return (
      <AlternativeProblemNotAttemptedWithoutTooltip className={className} />
    )
  return null
}

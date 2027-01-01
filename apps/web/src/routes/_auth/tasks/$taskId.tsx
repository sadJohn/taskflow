import { createFileRoute, Outlet } from '@tanstack/react-router'

export const Route = createFileRoute('/_auth/tasks/$taskId')({
  component: TaskDetailLayout,
})

function TaskDetailLayout() {
  return <Outlet />
}

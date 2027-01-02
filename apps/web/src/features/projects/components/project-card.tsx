import type { ProjectDto } from '@repo/shared'
import { Link } from '@tanstack/react-router'
import { Building2, CalendarClock } from 'lucide-react'
import { motion } from 'motion/react'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { formatDateTime } from '@/features/tasks/task-format'
import { useLanguage } from '@/hooks/use-language'
import { listItemVariants } from '@/lib/motion'

interface ProjectCardProps {
  project: ProjectDto
  organizationName?: string
}

export function ProjectCard({ project, organizationName }: ProjectCardProps) {
  const { t } = useTranslation()
  const { language } = useLanguage()

  return (
    <motion.div
      layout="position"
      variants={listItemVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
    >
      <Card className="flex flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-3">
          <Link
            to="/projects/$projectId"
            params={{ projectId: project.id }}
            className="min-w-0 flex-1 truncate font-medium underline-offset-4 hover:underline"
          >
            {project.name}
          </Link>
          <div className="flex shrink-0 items-center gap-2">
            {project.orgId && organizationName ? (
              <Badge variant="outline" className="max-w-40" title={organizationName}>
                <Building2 className="size-3" />
                <span className="truncate">{organizationName}</span>
              </Badge>
            ) : null}
            <Badge variant={project.status === 'active' ? 'secondary' : 'outline'}>
              {t(`projects.status.${project.status}`)}
            </Badge>
            <Badge variant={project.role === 'owner' ? 'default' : 'secondary'}>
              {t(`projects.role.${project.role}`)}
            </Badge>
          </div>
        </div>
        <div className="flex items-end justify-between gap-3">
          <p className="line-clamp-1 min-w-0 flex-1 text-sm text-muted-foreground">
            {project.description ?? t('projects.noDescription')}
          </p>
          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs text-muted-foreground">
            <CalendarClock className="size-3.5" />
            {formatDateTime(project.updatedAt, language)}
          </span>
        </div>
      </Card>
    </motion.div>
  )
}

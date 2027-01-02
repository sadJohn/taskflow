import { Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common'
import {
  type CreateOrganizationInput,
  createOrganizationSchema,
  type OrganizationDto,
  type OrganizationInvitationDto,
  type OrganizationInvitationPreviewDto,
  type OrganizationMemberDto,
  type TransferOwnershipInput,
  transferOwnershipSchema,
  type UpdateOrganizationInput,
  updateOrganizationSchema,
} from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorators.js'
import { RateLimit } from '../../common/decorators/rate-limit.decorator.js'
import { ZodBody } from '../../common/decorators/zod-param.decorator.js'
import { AuthGuard } from '../../common/guards/auth.guard.js'
import { RateLimitGuard } from '../../common/guards/rate-limit.guard.js'
import type { SessionUser } from '../auth/auth.service.js'
import { OrganizationService } from './organization.service.js'

@Controller('organizations')
@UseGuards(AuthGuard)
export class OrganizationController {
  constructor(private readonly organizationService: OrganizationService) {}

  @Post()
  // 按客户端 IP 维度限流
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'organization-create', limit: 10, windowMs: 60_000 })
  async create(
    @CurrentUser() user: SessionUser,
    @ZodBody(createOrganizationSchema) body: CreateOrganizationInput,
  ): Promise<OrganizationDto> {
    return this.organizationService.create(user.id, body)
  }

  @Get()
  async list(@CurrentUser() user: SessionUser): Promise<OrganizationDto[]> {
    return this.organizationService.list(user.id)
  }

  @Get('invitations/:token')
  async previewInvitation(
    @Param('token') token: string,
  ): Promise<OrganizationInvitationPreviewDto> {
    return this.organizationService.previewInvitation(token)
  }

  @Post('invitations/:token/accept')
  // 按客户端 IP 维度限流
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'organization-invitation-accept', limit: 20, windowMs: 60_000 })
  async acceptInvitation(
    @CurrentUser() user: SessionUser,
    @Param('token') token: string,
  ): Promise<OrganizationDto> {
    return this.organizationService.acceptInvitation(user.id, token)
  }

  @Post(':id/invitations')
  // 按客户端 IP 维度限流
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'organization-invitation-create', limit: 20, windowMs: 60_000 })
  async createInvitation(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
  ): Promise<OrganizationInvitationDto> {
    return this.organizationService.createInvitation(user.id, id)
  }

  @Get(':id/invitations')
  async listInvitations(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
  ): Promise<OrganizationInvitationDto[]> {
    return this.organizationService.listInvitations(user.id, id)
  }

  @Delete('invitations/:id')
  async revokeInvitation(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<null> {
    await this.organizationService.revokeInvitation(user.id, id)
    return null
  }

  @Get(':id')
  async get(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<OrganizationDto> {
    return this.organizationService.get(user.id, id)
  }

  @Patch(':id')
  async update(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @ZodBody(updateOrganizationSchema) body: UpdateOrganizationInput,
  ): Promise<OrganizationDto> {
    return this.organizationService.update(user.id, id, body)
  }

  @Delete(':id')
  async remove(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<null> {
    await this.organizationService.remove(user.id, id)
    return null
  }

  @Get(':id/members')
  async listMembers(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
  ): Promise<OrganizationMemberDto[]> {
    return this.organizationService.listMembers(user.id, id)
  }

  @Delete(':id/members/:userId')
  async removeMember(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Param('userId') userId: string,
  ): Promise<null> {
    await this.organizationService.removeMember(user.id, id, userId)
    return null
  }

  @Post(':id/leave')
  async leave(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<null> {
    await this.organizationService.leave(user.id, id)
    return null
  }

  @Post(':id/transfer-ownership')
  async transferOwnership(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @ZodBody(transferOwnershipSchema) body: TransferOwnershipInput,
  ): Promise<OrganizationDto> {
    return this.organizationService.transferOwnership(user.id, id, body)
  }
}

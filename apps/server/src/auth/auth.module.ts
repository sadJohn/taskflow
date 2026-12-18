import { Module } from '@nestjs/common'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { ConfigService } from '../config/config.service.js'
import { DATABASE } from '../database/database.constants.js'
import type { Database } from '../database/database.module.js'
import { AUTH } from './auth.constants.js'

@Module({
  providers: [
    {
      provide: AUTH,
      useFactory: (db: Database, configService: ConfigService) =>
        betterAuth({
          database: drizzleAdapter(db, {
            provider: 'pg',
          }),
          secret: configService.get('BETTER_AUTH_SECRET'),
          baseURL: configService.get('BETTER_AUTH_URL'),
        }),
      inject: [DATABASE, ConfigService],
    },
  ],
  exports: [AUTH],
})
export class AuthModule {}

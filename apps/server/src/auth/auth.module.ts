import { Module } from '@nestjs/common'
import { AUTH } from './auth.constants.js'
import { auth } from './auth.js'

@Module({
  providers: [
    {
      provide: AUTH,
      useValue: auth,
    },
  ],
  exports: [AUTH],
})
export class AuthModule {}

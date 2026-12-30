import {
  Injectable,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import { Role } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { LoginDto, RegisterDto } from './dto';

const SELF_ASSIGNABLE_ROLES: Role[] = [Role.CLIENT, Role.COURIER, Role.MERCHANT];

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async register(dto: RegisterDto) {
    const exists = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase() },
    });
    if (exists) throw new ConflictException('Ese correo ya está registrado');

    const role =
      dto.role && SELF_ASSIGNABLE_ROLES.includes(dto.role)
        ? dto.role
        : Role.CLIENT;

    const passwordHash = await bcrypt.hash(dto.password, 10);

    const user = await this.prisma.user.create({
      data: {
        fullName: dto.fullName,
        email: dto.email.toLowerCase(),
        phone: dto.phone,
        passwordHash,
        role,
        // Alta automática de perfil de repartidor si aplica
        ...(role === Role.COURIER
          ? { courier: { create: { vehicleType: 'MOTO' } } }
          : {}),
      },
      select: { id: true, fullName: true, email: true, role: true, phone: true },
    });

    const tokens = await this.issueTokens(user.id, user.email, user.role);
    return { user, ...tokens };
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase() },
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    const ok = await bcrypt.compare(dto.password, user.passwordHash);
    if (!ok) throw new UnauthorizedException('Credenciales inválidas');

    const tokens = await this.issueTokens(user.id, user.email, user.role);
    return {
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        role: user.role,
        phone: user.phone,
      },
      ...tokens,
    };
  }

  async refresh(refreshToken: string) {
    let payload: { sub?: string; email?: string; role?: string; type?: string };
    try {
      payload = await this.jwt.verifyAsync(refreshToken);
    } catch {
      throw new UnauthorizedException('Refresh token inválido o expirado');
    }
    if (payload.type !== 'refresh' || !payload.sub || !payload.email || !payload.role) {
      throw new UnauthorizedException('Refresh token inválido');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, role: true, isActive: true },
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Usuario inactivo');
    }

    return this.issueTokens(user.id, user.email, user.role);
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        avatarUrl: true,
        createdAt: true,
        courier: { select: { id: true, vehicleType: true, ratingAvg: true, deliveriesCount: true, isOnline: true } },
        ownedRestaurants: { select: { id: true, name: true, slug: true, isOpen: true } },
      },
    });
    if (!user) throw new UnauthorizedException();
    return user;
  }

  private async issueTokens(sub: string, email: string, role: Role) {
    const base = { sub, email, role };
    const [accessToken, refreshToken] = await Promise.all([
      this.jwt.signAsync({ ...base, type: 'access' }),
      this.jwt.signAsync(
        { ...base, type: 'refresh' },
        {
          expiresIn: this.config.get<string>(
            'jwt.refreshExpiresIn',
          ) as JwtSignOptions['expiresIn'],
        },
      ),
    ]);
    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: this.config.get<string>('jwt.expiresIn'),
    };
  }
}

'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  FileText,
  Layers,
  Users,
  ShieldCheck,
  LogOut,
  LayoutDashboard,
  Menu,
  X,
  UserCog,
  Palette,
  Upload,
} from 'lucide-react';
import { signOutAction } from '@/actions/auth.actions';
import type { Database, UserRole } from '@/lib/types/database.types';

type PerfilUsuario = Database['public']['Tables']['perfis_usuarios']['Row'];

interface AppNavigationProps {
  userEmail?: string;
  profile?: PerfilUsuario | null;
  children: React.ReactNode;
}

interface NavItemConfig {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
  roles?: UserRole[];
  exact?: boolean;
}

const NAV_ITEMS: NavItemConfig[] = [
  {
    href: '/',
    label: 'Painel',
    icon: LayoutDashboard,
    exact: true,
  },
  {
    href: '/contratos',
    label: 'Contratos',
    icon: FileText,
  },
  {
    href: '/atas',
    label: 'Atas',
    icon: Layers,
  },
  {
    href: '/fiscais',
    label: 'Fiscais',
    icon: Users,
  },
  {
    href: '/importacoes',
    label: 'Importações',
    icon: Upload,
    roles: ['ADMIN', 'GESTOR_CONTRATOS', 'FINANCEIRO'],
  },
  {
    href: '/auditoria',
    label: 'Auditoria',
    icon: ShieldCheck,
  },
  {
    href: '/usuarios',
    label: 'Usuários',
    icon: UserCog,
    adminOnly: true,
  },
];

export function AppNavigation({ userEmail, profile, children }: AppNavigationProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const pathname = usePathname();

  const isAdmin = profile?.role === 'ADMIN';
  const visibleNavItems = useMemo(() => {
    return NAV_ITEMS.filter((item) => {
      if (item.adminOnly && !isAdmin) return false;
      if (item.roles && (!profile?.role || !item.roles.includes(profile.role))) return false;
      return true;
    });
  }, [isAdmin, profile?.role]);

  const roleLabel = profile?.role ? profile.role.replace(/_/g, ' ') : 'USUÁRIO';

  return (
    <div className="min-h-screen flex flex-col bg-[#F1F5F9] text-slate-900 font-sans antialiased">
      {/* Barra Superior Horizontal Institucional (Padrão Planejamento Orçamentário / SUPAF) */}
      <header className="bg-[#0D1B2E] text-slate-200 border-b-2 border-amber-500 sticky top-0 z-40 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="h-14 flex items-center justify-between gap-4">
            {/* Marca + Órgão */}
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="lg:hidden p-1.5 text-slate-200 hover:text-white hover:bg-white/10 rounded-md transition-colors cursor-pointer"
                aria-label="Abrir Menu de Navegação"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>

              <Link
                href="/"
                className="flex items-center gap-2.5 hover:opacity-90 transition-opacity"
              >
                <img
                  src="/images/AVATAR_GOVRJ_branco.png"
                  alt="Governo do Estado do Rio de Janeiro"
                  className="h-8 w-auto object-contain shrink-0"
                />
                <div className="leading-tight">
                  <div className="text-xs sm:text-sm font-bold tracking-wide text-white uppercase">
                    SGC-SEMPI/RJ
                  </div>
                  <div className="hidden sm:block text-[11px] text-slate-400">
                    Órgão 59000 · Gestão Contratual
                  </div>
                </div>
              </Link>
            </div>

            {/* Navegação Horizontal Desktop */}
            <nav
              className="hidden lg:flex items-center gap-1 overflow-x-auto"
              aria-label="Navegação Principal"
            >
              {visibleNavItems.map((item) => {
                const isActive = item.exact
                  ? pathname === item.href
                  : pathname === item.href || pathname?.startsWith(`${item.href}/`);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all whitespace-nowrap ${
                      isActive
                        ? 'bg-amber-500 text-[#0D1B2E] shadow-xs'
                        : 'text-slate-300 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            {/* Usuário, Perfil e Sair */}
            <div className="flex items-center gap-2 shrink-0">
              <Link
                href="/perfil"
                title="Meu Perfil e Temas"
                className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md border text-xs transition-colors ${
                  pathname.startsWith('/perfil')
                    ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                    : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
                }`}
              >
                <Palette className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="hidden sm:inline font-medium max-w-[130px] truncate">
                  {profile?.nome_completo || userEmail || 'Perfil'}
                </span>
                <span className="hidden md:inline px-1.5 py-0.5 rounded-sm bg-amber-500/20 text-amber-300 font-mono text-[10px]">
                  {roleLabel}
                </span>
              </Link>

              <form action={signOutAction}>
                <button
                  type="submit"
                  title="Sair do Sistema"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:text-white hover:bg-white/10 border border-white/15 rounded-md transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Sair</span>
                </button>
              </form>
            </div>
          </div>

          {/* Menu Expansível Mobile / Tablet */}
          {mobileMenuOpen && (
            <nav
              className="lg:hidden py-3 border-t border-white/10 grid grid-cols-2 sm:grid-cols-3 gap-1.5"
              aria-label="Menu Mobile"
            >
              {visibleNavItems.map((item) => {
                const isActive = item.exact
                  ? pathname === item.href
                  : pathname === item.href || pathname?.startsWith(`${item.href}/`);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-2 px-3 py-2 rounded-md text-xs font-semibold transition-colors ${
                      isActive
                        ? 'bg-amber-500 text-[#0D1B2E]'
                        : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          )}
        </div>
      </header>

      {/* Conteúdo Principal em Largura Limpa */}
      <main className="flex-1 w-full">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
          {children}
        </div>
      </main>

      {/* Rodapé Discreto */}
      <footer className="border-t border-slate-200 bg-white/80 py-3 px-4 sm:px-6 lg:px-8 text-[11px] text-slate-500">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-1">
          <span>
            <strong className="text-slate-700">SGC-SEMPI/RJ</strong> · Secretaria de Estado da Mulher e de Políticas Inclusivas
          </span>
          <span className="font-mono text-slate-400">
            SEI-RJ • SIGA-RJ • SIAFE-Rio • IOERJ
          </span>
        </div>
      </footer>
    </div>
  );
}

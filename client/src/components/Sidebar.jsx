import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutGrid,
  Award,
  FileCheck,
  Briefcase,
  BarChart3,
  ShieldCheck,
  Fingerprint,
  ChevronRight,
  LogOut,
  Compass,
  GraduationCap,
  User,
  Bot,
  X
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function Sidebar({ mobileOpen = false, onClose = () => {} }) {
  const { user, profile, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    onClose();
    await logout();
    navigate('/login');
  };

  const isAdmin = user?.role === 'admin';

  const navItems = isAdmin
    ? [{ name: 'Admin', to: '/admin', icon: ShieldCheck }]
    : [
        { name: 'Overview', to: '/', icon: LayoutGrid },
        { name: 'My skills', to: '/skills', icon: Award },
        { name: 'Evidence', to: '/evidence', icon: FileCheck },
        { name: 'Job matching', to: '/jobs', icon: Briefcase },
        { name: 'Gap reports', to: '/reports', icon: BarChart3 },
        { name: 'Learning path', to: '/learning-path', icon: Compass },
        { name: 'Assessments', to: '/assessments', icon: GraduationCap },
        { name: 'Skill Coach', to: '/coach', icon: Bot },
        { name: 'Student profile', to: '/profile', icon: User }
      ];

  // Generate user initials
  const initials = user?.name
    ? user.name
        .split(' ')
        .map((n) => n[0])
        .slice(0, 2)
        .join('')
        .toUpperCase()
    : 'ST';

  const handleNavClick = () => {
    onClose();
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-30 md:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-[#0E1318] border-r border-[#1B232E] flex flex-col justify-between h-screen p-4 select-none transition-transform duration-200 md:sticky md:top-0 md:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand & User Profile */}
        <div className="space-y-6 overflow-y-auto">
          {/* Brand Logo */}
          <div className="flex items-center justify-between px-2 py-1">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-[#A3E635] flex items-center justify-center text-black shadow-[0_0_15px_rgba(163,230,53,0.3)]">
                <Fingerprint className="w-6 h-6 stroke-[2.4]" />
              </div>
              <div>
                <div className="text-base font-bold tracking-tight text-white flex items-center gap-1.5">
                  SkillTwin
                </div>
                <div className="text-[10px] tracking-wider uppercase font-semibold text-slate-400">
                  AI WORKSPACE
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="md:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#141B24]"
              aria-label="Close navigation menu"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* User Card */}
          <div
            onClick={() => {
              onClose();
              navigate(isAdmin ? '/admin' : '/profile');
            }}
            className="bg-[#141B24] border border-[#202B38] rounded-xl p-3 flex items-center justify-between hover:border-[#2D3D50] transition-colors cursor-pointer group"
            title={isAdmin ? 'Admin Console' : 'View & Edit Student Profile'}
          >
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-[#1F2A38] border border-[#2D3D50] flex items-center justify-center text-xs font-bold text-[#A3E635]">
              {initials}
            </div>
            <div className="truncate">
              <div className="text-xs font-semibold text-white truncate max-w-[110px]">
                {user?.name || 'Student Profile'}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {profile?.department ? 'Student profile' : 'Undergraduate'}
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-[#A3E635] transition-colors" />
        </div>

        {/* Navigation Section */}
        <div>
          <div className="text-[11px] font-bold text-slate-400 tracking-wider uppercase px-2 mb-2">
            Workspace
          </div>
          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  onClick={handleNavClick}
                  className={({ isActive }) =>
                    `flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                      isActive
                        ? 'bg-[#19241C] text-[#A3E635] border border-[#273B25]'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-[#141B24]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <div className="flex items-center gap-3">
                        <Icon
                          className={`w-4 h-4 ${
                            isActive ? 'text-[#A3E635]' : 'text-slate-400'
                          }`}
                        />
                        <span>{item.name}</span>
                      </div>
                      {item.badge && (
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                            isActive
                              ? 'bg-[#A3E635] text-black'
                              : 'bg-[#202B38] text-slate-400'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </>
                  )}
                </NavLink>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Bottom Privacy Card & Logout */}
      <div className="space-y-3 pt-4 border-t border-[#1B232E]">
        <div className="bg-[#121A15] border border-[#1E3023] rounded-xl p-3">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#A3E635] shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-semibold text-[#D1FAE5]">
                Your evidence is private
              </div>
              <div className="text-[11px] text-slate-400 leading-snug mt-0.5">
                Only you can see files and reports.
              </div>
            </div>
          </div>
        </div>

        <button
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-rose-400 hover:bg-[#1E1517] transition-all"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </aside>
    </>
  );
}

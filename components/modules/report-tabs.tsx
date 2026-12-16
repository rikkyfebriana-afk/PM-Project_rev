import Link from 'next/link';
import { Building2, UsersRound } from 'lucide-react';

export function ReportTabs({ active }: { active: 'board' | 'customer' }) {
  return (
    <nav
      aria-label="Jenis laporan"
      className="mx-auto flex max-w-[1660px] flex-wrap gap-2 px-4 pt-5 md:px-7"
    >
      {[
        {
          id: 'board',
          href: '/reports',
          label: 'Laporan BOD',
          Icon: Building2,
        },
        {
          id: 'customer',
          href: '/reports/customer',
          label: 'Progress Customer',
          Icon: UsersRound,
        },
      ].map(({ id, href, label, Icon }) => (
        <Link
          key={id}
          href={href}
          aria-current={active === id ? 'page' : undefined}
          className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${active === id ? 'border-[#17364a] bg-[#17364a] text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-teal-600 hover:text-teal-800'}`}
        >
          <Icon className="size-4" aria-hidden="true" />
          {label}
        </Link>
      ))}
    </nav>
  );
}

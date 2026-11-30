import type { ReactNode } from "react";

interface PageHeaderProps {
  /** Nombre del módulo, sobre el título */
  module?: string;
  title: string;
  /** Contexto de cliente, periodo o alcance */
  context?: ReactNode;
  /** Acciones del módulo; la principal va al final */
  actions?: ReactNode;
}

/** Encabezado común de cada módulo: título, contexto y acciones. */
const PageHeader = ({ module, title, context, actions }: PageHeaderProps) => (
  <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pt-6 pb-4">
    <div className="min-w-0">
      {module && <p className="irm-eyebrow mb-1">{module}</p>}
      <h1 className="irm-page-title">{title}</h1>
      {context && <div className="mt-1.5 text-sm text-muted-foreground">{context}</div>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </header>
);

export default PageHeader;

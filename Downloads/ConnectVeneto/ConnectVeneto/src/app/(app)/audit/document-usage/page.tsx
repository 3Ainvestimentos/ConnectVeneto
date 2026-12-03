"use client";

import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Papa from 'papaparse';
import { endOfDay, format, parseISO, startOfDay } from 'date-fns';
import { Clock, Eye, FileDown, Search, Timer, Users as UsersIcon } from 'lucide-react';
import { getCollectionWithQuery } from '@/lib/firestore-service';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/shared/components/ui/table';
import { Skeleton } from '@/shared/components/ui/skeleton';
import { Button } from '@/shared/components/ui/button';
import { Input } from '@/shared/components/ui/input';
import { Badge } from '@/shared/components/ui/badge';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/shared/components/ui/select';
import { useAudit } from '@/contexts/AuditContext';
import {
    buildDocumentUsageRows,
    DOCUMENT_AUDIT_SOURCE,
    DOCUMENT_OPEN_MODE_LABEL,
    formatPreciseDuration,
    isDocumentAuditEvent,
    listUsedDocuments,
    listUsedWorkspaces,
    summarizeDocumentUsage,
    toDocumentUsageCsv,
    workspaceLabelOf,
    type DocumentAuditEvent,
} from '@/lib/document-audit';

const ALL_DOCUMENTS = '__todos__';
const ALL_WORKSPACES = '__todos_espacos__';

/** Hora local de São Paulo, como o auditor lê na agenda. */
const formatMoment = (iso: string | null): string => {
    if (!iso) return '—';
    try {
        return format(parseISO(iso), "dd/MM/yyyy HH:mm:ss");
    } catch {
        return iso;
    }
};

/**
 * Uso dos materiais da Biblioteca Comercial, uma linha por abertura: quem abriu, o
 * que abriu, o momento exato, quanto tempo ficou aberto e quanto desse tempo esteve
 * em foco na tela.
 *
 * Para qual cliente o material foi usado não é perguntado a ninguém — o cruzamento é
 * feito depois, confrontando o horário da abertura com a agenda de quem abriu. Por
 * isso o CSV leva os horários também em ISO 8601.
 */
export default function DocumentUsagePage() {
    const { dateRange } = useAudit();
    const [workspaceFilter, setWorkspaceFilter] = useState<string>(ALL_WORKSPACES);
    const [documentFilter, setDocumentFilter] = useState<string>(ALL_DOCUMENTS);
    const [search, setSearch] = useState('');

    const from = dateRange?.from ? startOfDay(dateRange.from).toISOString() : null;
    const to = dateRange?.to ? endOfDay(dateRange.to).toISOString() : null;

    const { data: events = [], isLoading, error } = useQuery<DocumentAuditEvent[]>({
        queryKey: ['audit_logs', 'document-usage', from, to],
        enabled: !!from && !!to,
        // Faixa num único campo (timestamp ISO ordena como texto): não exige índice composto.
        queryFn: () =>
            getCollectionWithQuery<Omit<DocumentAuditEvent, 'id'>>('audit_logs', [
                { field: 'timestamp', operator: '>=', value: from },
                { field: 'timestamp', operator: '<=', value: to },
            ]),
    });

    const allRows = useMemo(() => {
        const relevant = events.filter(
            (event) => isDocumentAuditEvent(event) && event.details?.source === DOCUMENT_AUDIT_SOURCE
        );
        return buildDocumentUsageRows(relevant);
    }, [events]);

    const workspaces = useMemo(() => listUsedWorkspaces(allRows), [allRows]);

    // A lista de materiais segue o espaço escolhido: filtrar por aba e por material
    // de outra aba devolveria sempre vazio.
    const documents = useMemo(
        () =>
            listUsedDocuments(
                workspaceFilter === ALL_WORKSPACES
                    ? allRows
                    : allRows.filter((row) => row.workspaceId === workspaceFilter)
            ),
        [allRows, workspaceFilter]
    );

    const rows = useMemo(() => {
        const term = search.trim().toLowerCase();
        return allRows.filter((row) => {
            if (workspaceFilter !== ALL_WORKSPACES && row.workspaceId !== workspaceFilter) return false;
            if (documentFilter !== ALL_DOCUMENTS && row.documentId !== documentFilter) return false;
            if (!term) return true;
            return (
                row.userName.toLowerCase().includes(term) ||
                row.userEmail.toLowerCase().includes(term) ||
                row.documentName.toLowerCase().includes(term)
            );
        });
    }, [allRows, workspaceFilter, documentFilter, search]);

    const totals = useMemo(() => summarizeDocumentUsage(rows), [rows]);

    const handleExport = () => {
        const csv = Papa.unparse(toDocumentUsageCsv(rows));
        const blob = new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `uso_biblioteca_comercial_${format(new Date(), 'yyyy-MM-dd')}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(link.href);
    };

    const renderSkeleton = () => (
        <div className="space-y-2">
            {[...Array(8)].map((_, index) => <Skeleton key={index} className="h-12 w-full" />)}
        </div>
    );

    return (
        <div className="space-y-6">
            <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <CardTitle className="flex items-center gap-2">
                            <Timer className="h-6 w-6" />
                            Uso dos materiais da Biblioteca Comercial
                        </CardTitle>
                        <CardDescription>
                            Uma linha por abertura: quem abriu, o momento exato, quanto tempo o material
                            ficou aberto e quanto desse tempo esteve em foco na tela. Para cruzar com a
                            reunião e o cliente, confronte o horário da abertura com a agenda da pessoa —
                            o CSV traz os horários em ISO 8601.
                        </CardDescription>
                    </div>
                    <Button
                        onClick={handleExport}
                        disabled={isLoading || rows.length === 0}
                        className="bg-admin-primary hover:bg-admin-primary/90 shrink-0"
                    >
                        <FileDown className="mr-2 h-4 w-4" />
                        Exportar CSV
                    </Button>
                </CardHeader>
            </Card>

            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Aberturas no período</CardTitle>
                        <Eye className="h-5 w-5 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                        {isLoading ? <Skeleton className="h-8 w-20" /> : (
                            <p className="text-2xl font-bold">{totals.openings}</p>
                        )}
                    </CardContent>
                </Card>
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Pessoas distintas</CardTitle>
                        <UsersIcon className="h-5 w-5 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                        {isLoading ? <Skeleton className="h-8 w-20" /> : (
                            <p className="text-2xl font-bold">{totals.people}</p>
                        )}
                    </CardContent>
                </Card>
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Tempo em foco</CardTitle>
                        <Clock className="h-5 w-5 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                        {isLoading ? <Skeleton className="h-8 w-20" /> : (
                            <>
                                <p className="text-2xl font-bold">{formatPreciseDuration(totals.focusSeconds)}</p>
                                <p className="text-xs text-muted-foreground">
                                    de {formatPreciseDuration(totals.openSeconds)} com algum material aberto
                                </p>
                            </>
                        )}
                    </CardContent>
                </Card>
            </div>

            <Card>
                <CardHeader className="space-y-3">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <div>
                            <CardTitle className="text-lg">Aberturas</CardTitle>
                            <CardDescription>Da mais recente para a mais antiga.</CardDescription>
                        </div>
                        <div className="flex flex-col gap-2 sm:flex-row">
                            <Select
                                value={workspaceFilter}
                                onValueChange={(value) => {
                                    setWorkspaceFilter(value);
                                    setDocumentFilter(ALL_DOCUMENTS);
                                }}
                            >
                                <SelectTrigger className="w-full sm:w-[220px]">
                                    <SelectValue placeholder="Todos os espaços" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value={ALL_WORKSPACES}>Todos os espaços</SelectItem>
                                    {workspaces.map((item) => (
                                        <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <Select value={documentFilter} onValueChange={setDocumentFilter}>
                                <SelectTrigger className="w-full sm:w-[280px]">
                                    <SelectValue placeholder="Todos os materiais" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value={ALL_DOCUMENTS}>Todos os materiais</SelectItem>
                                    {documents.map((item) => (
                                        <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <div className="relative w-full sm:w-[240px]">
                                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                                <Input
                                    value={search}
                                    onChange={(event) => setSearch(event.target.value)}
                                    placeholder="Buscar pessoa ou material"
                                    className="pl-9"
                                    aria-label="Buscar por pessoa ou material"
                                />
                            </div>
                        </div>
                    </div>
                </CardHeader>
                <CardContent>
                    {error && (
                        <p className="mb-4 text-sm text-destructive">
                            Não foi possível carregar os registros de auditoria.
                        </p>
                    )}
                    {isLoading ? renderSkeleton() : rows.length === 0 ? (
                        <div className="rounded-lg border-2 border-dashed px-6 py-10 text-center">
                            <Timer className="mx-auto h-12 w-12 text-muted-foreground" />
                            <h3 className="mt-4 text-lg font-medium text-foreground">
                                Nenhuma abertura no período
                            </h3>
                            <p className="mt-1 text-sm text-muted-foreground">
                                Ajuste o período no topo da página ou limpe os filtros.
                            </p>
                        </div>
                    ) : (
                        <div className="overflow-x-auto rounded-lg border">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Pessoa</TableHead>
                                        <TableHead>Espaço</TableHead>
                                        <TableHead>Material</TableHead>
                                        <TableHead>Abertura</TableHead>
                                        <TableHead>Última presença</TableHead>
                                        <TableHead className="text-right">Em foco</TableHead>
                                        <TableHead className="text-right">Aberto</TableHead>
                                        <TableHead>Onde abriu</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {rows.map((row) => (
                                        <TableRow key={row.key}>
                                            <TableCell>
                                                <div className="font-medium">{row.userName}</div>
                                                <div className="text-xs text-muted-foreground">{row.userEmail || '—'}</div>
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                                                {workspaceLabelOf(row)}
                                            </TableCell>
                                            <TableCell className="max-w-[260px]">
                                                <div className="truncate font-medium" title={row.documentName}>
                                                    {row.documentName}
                                                </div>
                                                {row.contentType && (
                                                    <div className="text-xs uppercase text-muted-foreground">{row.contentType}</div>
                                                )}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap font-mono text-xs">
                                                {formatMoment(row.openedAt)}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap font-mono text-xs">
                                                {formatMoment(row.lastSeenAt)}
                                            </TableCell>
                                            <TableCell className="text-right font-mono font-semibold">
                                                {row.timeTracked ? formatPreciseDuration(row.focusSeconds) : '—'}
                                            </TableCell>
                                            <TableCell className="text-right font-mono">
                                                {row.timeTracked ? formatPreciseDuration(row.openSeconds) : '—'}
                                            </TableCell>
                                            <TableCell>
                                                <Badge variant={row.openMode === 'viewer' ? 'secondary' : 'outline'} className="whitespace-nowrap">
                                                    {row.openMode ? DOCUMENT_OPEN_MODE_LABEL[row.openMode] : 'Não informado'}
                                                </Badge>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>
                    )}
                    <p className="mt-4 text-xs text-muted-foreground">
                        “Em foco” conta só o tempo com a aba visível e a janela em foco — é a medida de uso
                        efetivo. “Aberto” é o relógio de parede com o material no visualizador. Aberturas
                        fora do visualizador do Connect (links, PPT, áudio) aparecem sem tempo: o rastro
                        termina na abertura.
                    </p>
                </CardContent>
            </Card>
        </div>
    );
}

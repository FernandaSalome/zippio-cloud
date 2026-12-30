"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../../../../lib/api";
import { usePanel } from "../../../../lib/panel-context";
import { useToast } from "../../../../lib/toast";
import type { Restaurant } from "../../../../lib/types";
import {
  Button,
  EmptyState,
  Field,
  LoadingBlock,
  Modal,
  inputClass,
} from "../../../../components/ui";

interface FormState {
  name: string;
  category: string;
  description: string;
  address: string;
  city: string;
  phone: string;
  minOrder: string;
  deliveryFee: string;
  prepTimeMin: string;
}

export default function ComercioPage() {
  const { current, loading, patch } = usePanel();
  const toast = useToast();
  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);

  useEffect(() => {
    if (!current) return;
    setForm({
      name: current.name,
      category: current.category ?? "",
      description: current.description ?? "",
      address: current.address ?? "",
      city: current.city ?? "",
      phone: current.phone ?? "",
      minOrder: String(current.minOrder ?? 0),
      deliveryFee: String(current.deliveryFee ?? 0),
      prepTimeMin: String(current.prepTimeMin ?? 20),
    });
  }, [current]);

  if (loading && !current) return <LoadingBlock />;

  if (!current || !form) {
    return (
      <EmptyState
        icon="🏪"
        title="Sin comercio asignado"
        hint="Esta cuenta administrativa no tiene un comercio propio que configurar."
      />
    );
  }

  const set = (key: keyof FormState, value: string) =>
    setForm((f) => (f ? { ...f, [key]: value } : f));

  async function patchRestaurant(data: Record<string, unknown>, successMsg: string) {
    const updated = await api.patch<Restaurant>(`/restaurants/${current!.id}`, data);
    patch(updated);
    toast.push("success", successMsg);
    return updated;
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!form || !current) return;
    if (!form.name.trim()) return setError("El nombre es obligatorio.");
    setSaving(true);
    try {
      await patchRestaurant(
        {
          name: form.name.trim(),
          category: form.category.trim(),
          description: form.description.trim(),
          address: form.address.trim(),
          city: form.city.trim(),
          phone: form.phone.trim(),
          minOrder: Number(form.minOrder || 0),
          deliveryFee: Number(form.deliveryFee || 0),
          prepTimeMin: Number(form.prepTimeMin || 20),
        },
        "Cambios guardados",
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudieron guardar los cambios.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleOpen() {
    if (!current) return;
    const next = !current.isOpen;
    try {
      await patchRestaurant({ isOpen: next }, next ? "Comercio abierto" : "Comercio cerrado");
    } catch (err) {
      toast.push("error", err instanceof ApiError ? err.message : "No se pudo cambiar el estado.");
    }
  }

  async function toggleAutoAccept() {
    if (!current) return;
    const next = !current.autoAccept;
    try {
      await patchRestaurant(
        { autoAccept: next },
        next ? "Aceptación automática activada" : "Tendrás que confirmar cada pedido",
      );
    } catch (err) {
      toast.push("error", err instanceof ApiError ? err.message : "No se pudo cambiar.");
    }
  }

  async function deactivate() {
    if (!current) return;
    setSaving(true);
    try {
      await api.del(`/restaurants/${current.id}`);
      toast.push("success", "Comercio desactivado");
      setConfirmClose(false);
      window.location.reload();
    } catch (err) {
      toast.push("error", err instanceof ApiError ? err.message : "No se pudo desactivar.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Comercio</h1>
        <p className="text-sm text-muted">
          Datos visibles en la app del cliente · <span className="font-mono">{current.slug}</span>
        </p>
      </div>

      {/* ---------- Estado rápido ---------- */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div
          className={`flex items-center justify-between gap-4 rounded-2xl border p-5 ${
            current.isOpen ? "border-emerald-200 bg-emerald-50" : "border-rose-200 bg-rose-50"
          }`}
        >
          <div>
            <p className="font-bold text-ink">{current.isOpen ? "Abierto" : "Cerrado"}</p>
            <p className="text-xs text-muted">
              {current.isOpen
                ? "Los clientes pueden hacer pedidos ahora mismo."
                : "No aparecerás como abierto en el catálogo."}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={current.isOpen}
            onClick={() => void toggleOpen()}
            className={`relative inline-flex h-7 w-14 shrink-0 items-center rounded-full transition ${
              current.isOpen ? "bg-emerald-500" : "bg-rose-300"
            }`}
          >
            <span
              className={`inline-block size-6 transform rounded-full bg-white shadow transition ${
                current.isOpen ? "translate-x-7.5" : "translate-x-1"
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between gap-4 rounded-2xl border border-line bg-white p-5">
          <div>
            <p className="font-bold text-ink">Aceptación automática</p>
            <p className="text-xs text-muted">
              {current.autoAccept
                ? "Los pedidos se confirman solos."
                : "Debes aceptar o rechazar cada pedido."}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={current.autoAccept}
            onClick={() => void toggleAutoAccept()}
            className={`relative inline-flex h-7 w-14 shrink-0 items-center rounded-full transition ${
              current.autoAccept ? "bg-ink" : "bg-line"
            }`}
          >
            <span
              className={`inline-block size-6 transform rounded-full bg-white shadow transition ${
                current.autoAccept ? "translate-x-7.5" : "translate-x-1"
              }`}
            />
          </button>
        </div>
      </div>

      {/* ---------- Formulario ---------- */}
      <form onSubmit={save} className="rounded-2xl border border-line bg-white p-5">
        <h2 className="font-bold text-ink">Información pública</h2>
        <p className="text-xs text-muted">Aparece en el catálogo y en la ficha del restaurante.</p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Nombre *">
            <input
              className={inputClass}
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              maxLength={80}
              required
            />
          </Field>
          <Field label="Categoría">
            <input
              className={inputClass}
              value={form.category}
              onChange={(e) => set("category", e.target.value)}
              maxLength={120}
              placeholder="Hamburguesas"
            />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Descripción">
              <textarea
                className={`${inputClass} min-h-24 resize-y`}
                value={form.description}
                onChange={(e) => set("description", e.target.value)}
                maxLength={500}
                placeholder="Cuéntale a tus clientes qué te hace especial."
              />
            </Field>
          </div>
          <Field label="Dirección">
            <input
              className={inputClass}
              value={form.address}
              onChange={(e) => set("address", e.target.value)}
              maxLength={160}
            />
          </Field>
          <Field label="Ciudad">
            <input
              className={inputClass}
              value={form.city}
              onChange={(e) => set("city", e.target.value)}
              maxLength={80}
            />
          </Field>
          <Field label="Teléfono">
            <input
              className={inputClass}
              value={form.phone}
              onChange={(e) => set("phone", e.target.value)}
              maxLength={30}
              placeholder="+57 300 000 0000"
            />
          </Field>
          <Field label="Tiempo de preparación (min)">
            <input
              type="number"
              min="1"
              className={inputClass}
              value={form.prepTimeMin}
              onChange={(e) => set("prepTimeMin", e.target.value)}
            />
          </Field>
          <Field label="Pedido mínimo">
            <input
              type="number"
              min="0"
              step="0.01"
              className={inputClass}
              value={form.minOrder}
              onChange={(e) => set("minOrder", e.target.value)}
            />
          </Field>
          <Field label="Costo de envío">
            <input
              type="number"
              min="0"
              step="0.01"
              className={inputClass}
              value={form.deliveryFee}
              onChange={(e) => set("deliveryFee", e.target.value)}
            />
          </Field>
        </div>

        <div className="mt-3 flex flex-wrap gap-4 rounded-xl bg-paper px-4 py-3 text-xs text-muted">
          <span>
            Coordenadas: <b className="text-ink">{current.lat}, {current.lng}</b>
          </span>
          <span>
            Valoración: <b className="text-ink">{Number(current.ratingAvg).toFixed(1)} ★</b>
          </span>
          <span>
            Estado: <b className="text-ink">{current.status}</b>
          </span>
        </div>

        {error && (
          <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-800">
            {error}
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => window.location.reload()}>
            Descartar
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? "Guardando…" : "Guardar cambios"}
          </Button>
        </div>
      </form>

      {/* ---------- Zona de peligro ---------- */}
      <section className="rounded-2xl border border-rose-200 bg-rose-50 p-5">
        <h2 className="font-bold text-rose-900">Zona de peligro</h2>
        <p className="mt-1 text-sm text-rose-800/80">
          Desactivar el comercio lo oculta del catálogo. Sus pedidos y menú se conservan.
        </p>
        <Button variant="danger" size="sm" className="mt-3" onClick={() => setConfirmClose(true)}>
          Desactivar comercio
        </Button>
      </section>

      <Modal
        open={confirmClose}
        onClose={() => setConfirmClose(false)}
        title="Desactivar comercio"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmClose(false)}>
              Cancelar
            </Button>
            <Button variant="danger" disabled={saving} onClick={() => void deactivate()}>
              {saving ? "Desactivando…" : "Sí, desactivar"}
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          <span className="font-bold text-ink">{current.name}</span> dejará de aparecer en la app
          del cliente. Esta acción puede revertirse contactando con soporte.
        </p>
      </Modal>
    </div>
  );
}

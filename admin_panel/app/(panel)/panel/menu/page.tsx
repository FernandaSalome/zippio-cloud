"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { api, ApiError } from "../../../../lib/api";
import { usePanel } from "../../../../lib/panel-context";
import { useToast } from "../../../../lib/toast";
import { money } from "../../../../lib/format";
import type { Category, Product, Restaurant } from "../../../../lib/types";
import {
  Button,
  EmptyState,
  Field,
  LoadingBlock,
  Modal,
  inputClass,
} from "../../../../components/ui";

const EMPTY_PRODUCT = {
  name: "",
  description: "",
  price: "",
  categoryId: "",
  stock: "0",
  stockControl: false,
  isAvailable: true,
  preparationTime: "",
  sortOrder: "0",
  imageUrl: "",
};

export default function MenuPage() {
  const { current, loading: loadingRestaurants } = usePanel();
  const toast = useToast();

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>("ALL");
  const [search, setSearch] = useState("");

  const [productModal, setProductModal] = useState<{
    mode: "create" | "edit";
    product?: Product;
  } | null>(null);
  const [categoryModal, setCategoryModal] = useState(false);
  const [deleting, setDeleting] = useState<Product | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (restaurant: Restaurant) => {
    setLoading(true);
    try {
      const [prodRes, cats] = await Promise.all([
        api.get<{ items: Product[] }>(`/products?restaurantId=${restaurant.id}`),
        api.get<Category[]>(`/restaurants/${restaurant.id}/categories`),
      ]);
      setProducts(prodRes.items);
      setCategories(cats);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar el menú.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (current) void load(current);
    else setLoading(false);
  }, [current, load]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (filter !== "ALL" && (p.categoryId ?? "") !== filter) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [products, filter, search]);

  const byCategory = useMemo(() => {
    const map = new Map<string, Product[]>();
    for (const p of visible) {
      const key = p.categoryId ?? "";
      map.set(key, [...(map.get(key) ?? []), p]);
    }
    return map;
  }, [visible]);

  /** Secciones a pintar: las categorías + "Sin categoría" si hay productos huérfanos. */
  const sections = useMemo(() => {
    const list = [...categories];
    if (byCategory.has("")) {
      list.push({
        id: "",
        name: "Sin categoría",
        restaurantId: current?.id ?? "",
        sortOrder: 999,
      });
    }
    return list;
  }, [categories, byCategory, current]);

  async function toggle(p: Product) {
    try {
      const updated = await api.patch<Product>(`/products/${p.id}/toggle`);
      setProducts((prev) => prev.map((x) => (x.id === p.id ? { ...x, ...updated } : x)));
      toast.push(
        "success",
        `${updated.name} ahora está ${updated.isAvailable ? "disponible" : "agotado"}`,
      );
    } catch (err) {
      toast.push("error", err instanceof ApiError ? err.message : "No se pudo actualizar.");
    }
  }

  async function remove(p: Product) {
    setBusy(true);
    try {
      await api.del(`/products/${p.id}`);
      setProducts((prev) => prev.filter((x) => x.id !== p.id));
      toast.push("success", `${p.name} eliminado`);
      setDeleting(null);
    } catch (err) {
      toast.push("error", err instanceof ApiError ? err.message : "No se pudo eliminar.");
    } finally {
      setBusy(false);
    }
  }

  async function saveProduct(form: typeof EMPTY_PRODUCT) {
    if (!current) return;
    const payload = {
      restaurantId: current.id,
      name: form.name.trim(),
      description: form.description.trim() || undefined,
      price: Number(form.price),
      categoryId: form.categoryId || undefined,
      stock: Number(form.stock ?? 0),
      stockControl: form.stockControl,
      isAvailable: form.isAvailable,
      preparationTime: form.preparationTime ? Number(form.preparationTime) : undefined,
      sortOrder: Number(form.sortOrder ?? 0),
      imageUrl: form.imageUrl.trim() || undefined,
    };

    if (productModal?.mode === "edit" && productModal.product) {
      const update = {
        name: payload.name,
        description: payload.description,
        price: payload.price,
        categoryId: payload.categoryId,
        stock: payload.stock,
        stockControl: payload.stockControl,
        isAvailable: payload.isAvailable,
        preparationTime: payload.preparationTime,
        sortOrder: payload.sortOrder,
        imageUrl: payload.imageUrl,
      };
      const updated = await api.patch<Product>(`/products/${productModal.product.id}`, update);
      setProducts((prev) => prev.map((x) => (x.id === updated.id ? { ...x, ...updated } : x)));
      toast.push("success", `${updated.name} actualizado`);
    } else {
      const created = await api.post<Product>("/products", payload);
      setProducts((prev) => [...prev, created]);
      toast.push("success", `${created.name} añadido al menú`);
    }
    setProductModal(null);
  }

  async function saveCategory(name: string) {
    if (!current || !name.trim()) return;
    const created = await api.post<Category>("/categories", {
      restaurantId: current.id,
      name: name.trim(),
      sortOrder: categories.length,
    });
    setCategories((prev) => [...prev, created]);
    setCategoryModal(false);
    toast.push("success", `Categoría "${created.name}" creada`);
  }

  if (loadingRestaurants) return <LoadingBlock />;

  if (!current) {
    return (
      <EmptyState
        icon="🏪"
        title="Sin comercio asignado"
        hint="Esta cuenta administrativa no tiene un comercio propio. Entra con una cuenta de comercio para gestionar el menú."
      />
    );
  }

  if (loading && products.length === 0 && !error) return <LoadingBlock label="Cargando menú…" />;

  if (error) {
    return (
      <EmptyState
        icon="!"
        title="No se pudo cargar el menú"
        hint={error}
        action={<Button onClick={() => void load(current)}>Reintentar</Button>}
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Menú</h1>
          <p className="text-sm text-muted">
            {products.length} productos · {categories.length} categorías
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" onClick={() => setCategoryModal(true)}>
            + Categoría
          </Button>
          <Button
            size="sm"
            onClick={() => setProductModal({ mode: "create" })}
            disabled={categories.length === 0}
            title={categories.length === 0 ? "Crea una categoría primero" : undefined}
          >
            + Producto
          </Button>
        </div>
      </div>

      {categories.length === 0 ? (
        <EmptyState
          icon="📂"
          title="Empieza creando una categoría"
          hint="Las categorías ordenan tu menú en la app del cliente: entrantes, platos, bebidas…"
          action={<Button onClick={() => setCategoryModal(true)}>Crear categoría</Button>}
        />
      ) : (
        <>
          {/* Filtros */}
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar producto…"
              className={`${inputClass} max-w-56`}
            />
            <div className="flex flex-wrap gap-2">
              <FilterChip
                active={filter === "ALL"}
                onClick={() => setFilter("ALL")}
                label="Todos"
              />
              {categories.map((c) => (
                <FilterChip
                  key={c.id}
                  active={filter === c.id}
                  onClick={() => setFilter(c.id)}
                  label={c.name}
                />
              ))}
              {byCategory.has("") && (
                <FilterChip
                  active={filter === ""}
                  onClick={() => setFilter("")}
                  label="Sin categoría"
                />
              )}
            </div>
          </div>

          {/* Lista por categoría */}
          {sections.map((cat) => {
            const items = byCategory.get(cat.id) ?? [];
            if (filter !== "ALL" && filter !== cat.id) return null;
            if (items.length === 0 && search) return null;
            return (
              <section key={cat.id} className="rounded-2xl border border-line bg-white">
                <header className="flex items-center justify-between border-b border-line px-5 py-3.5">
                  <h2 className="font-bold text-ink">{cat.name}</h2>
                  <span className="text-xs text-muted">{items.length} productos</span>
                </header>
                {items.length === 0 ? (
                  <p className="px-5 py-6 text-sm text-muted">
                    Esta categoría está vacía. Añade productos con el botón superior.
                  </p>
                ) : (
                  <ul className="divide-y divide-line">
                    {items.map((p) => (
                      <li
                        key={p.id}
                        className="flex flex-wrap items-center gap-3 px-5 py-3.5 transition hover:bg-paper/70"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold text-ink">
                            {p.name}
                            {p.description && (
                              <span className="ml-2 hidden text-xs font-normal text-muted sm:inline">
                                {p.description}
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-muted">
                            {money(p.price)}
                            {p.stockControl ? ` · stock ${p.stock}` : ""}
                            {p.preparationTime ? ` · ${p.preparationTime} min` : ""}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => void toggle(p)}
                          aria-pressed={p.isAvailable}
                          title={
                            p.isAvailable
                              ? "Disponible — pulsa para marcar agotado"
                              : "Agotado — pulsa para disponibilizar"
                          }
                          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
                            p.isAvailable ? "bg-emerald-500" : "bg-line"
                          }`}
                        >
                          <span
                            className={`inline-block size-5 transform rounded-full bg-white shadow transition ${
                              p.isAvailable ? "translate-x-5.5" : "translate-x-0.5"
                            }`}
                          />
                        </button>
                        <span
                          className={`w-20 text-right text-[11px] font-bold uppercase ${p.isAvailable ? "text-emerald-600" : "text-muted"}`}
                        >
                          {p.isAvailable ? "Disponible" : "Agotado"}
                        </span>

                        <div className="flex gap-1.5">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setProductModal({ mode: "edit", product: p })}
                          >
                            Editar
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setDeleting(p)}
                            className="!text-rose-600 hover:!bg-rose-50"
                          >
                            Borrar
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </>
      )}

      {/* ---------- Modal producto ---------- */}
      <ProductFormModal
        state={productModal}
        categories={categories}
        onClose={() => setProductModal(null)}
        onSubmit={saveProduct}
      />

      {/* ---------- Modal categoría ---------- */}
      <CategoryModal
        open={categoryModal}
        onClose={() => setCategoryModal(false)}
        onSubmit={saveCategory}
      />

      {/* ---------- Confirmar borrado ---------- */}
      <Modal
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Eliminar producto"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Cancelar
            </Button>
            <Button variant="danger" disabled={busy} onClick={() => deleting && void remove(deleting)}>
              {busy ? "Eliminando…" : "Eliminar"}
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          Se eliminará <span className="font-bold text-ink">{deleting?.name}</span> del menú. Los
          pedidos que ya incluyan este artículo conservan su precio histórico.
        </p>
      </Modal>
    </div>
  );
}

/* ---------- piezas ---------- */

function FilterChip({
  active,
  onClick,
  label,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-3.5 py-1.5 text-[13px] font-bold transition ${
        active ? "bg-ink text-brand" : "bg-white text-muted ring-1 ring-line hover:text-ink"
      }`}
    >
      {label}
    </button>
  );
}

function ProductFormModal({
  state,
  categories,
  onClose,
  onSubmit,
}: {
  state: { mode: "create" | "edit"; product?: Product } | null;
  categories: Category[];
  onClose: () => void;
  onSubmit: (form: typeof EMPTY_PRODUCT) => Promise<void>;
}) {
  const [form, setForm] = useState(EMPTY_PRODUCT);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!state) return;
    setError(null);
    setForm(
      state.product
        ? {
            name: state.product.name,
            description: state.product.description ?? "",
            price: String(state.product.price),
            categoryId: state.product.categoryId ?? "",
            stock: String(state.product.stock ?? 0),
            stockControl: state.product.stockControl,
            isAvailable: state.product.isAvailable,
            preparationTime: state.product.preparationTime ? String(state.product.preparationTime) : "",
            sortOrder: String(state.product.sortOrder ?? 0),
            imageUrl: state.product.imageUrl ?? "",
          }
        : EMPTY_PRODUCT,
    );
  }, [state]);

  if (!state) return null;

  const set = <K extends keyof typeof EMPTY_PRODUCT>(key: K, value: (typeof EMPTY_PRODUCT)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!form.name.trim()) return setError("El nombre es obligatorio.");
    if (!form.price || Number(form.price) <= 0) return setError("Indica un precio válido.");
    setSaving(true);
    try {
      await onSubmit(form);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={state.mode === "edit" ? "Editar producto" : "Nuevo producto"}
      width="max-w-xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button form="product-form" type="submit" disabled={saving}>
            {saving ? "Guardando…" : "Guardar"}
          </Button>
        </>
      }
    >
      <form id="product-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Nombre *">
            <input
              className={inputClass}
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              maxLength={80}
              required
              placeholder="p. ej. Burger Clásica"
            />
          </Field>
        </div>

        <div className="sm:col-span-2">
          <Field label="Descripción">
            <textarea
              className={`${inputClass} min-h-20 resize-y`}
              value={form.description}
              onChange={(e) => set("description", e.target.value)}
              maxLength={400}
              placeholder="Ingredientes, porciones…"
            />
          </Field>
        </div>

        <Field label="Precio *">
          <input
            type="number"
            step="0.01"
            min="0"
            className={inputClass}
            value={form.price}
            onChange={(e) => set("price", e.target.value)}
            required
          />
        </Field>

        <Field label="Categoría">
          <select
            className={inputClass}
            value={form.categoryId}
            onChange={(e) => set("categoryId", e.target.value)}
          >
            <option value="">Sin categoría</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Tiempo de preparación (min)">
          <input
            type="number"
            min="0"
            className={inputClass}
            value={form.preparationTime}
            onChange={(e) => set("preparationTime", e.target.value)}
            placeholder="15"
          />
        </Field>

        <Field label="Orden en la lista">
          <input
            type="number"
            className={inputClass}
            value={form.sortOrder}
            onChange={(e) => set("sortOrder", e.target.value)}
          />
        </Field>

        <Field label="Stock" hint="Solo se descuenta si activas el control de stock.">
          <input
            type="number"
            min="0"
            className={inputClass}
            value={form.stock}
            onChange={(e) => set("stock", e.target.value)}
            disabled={!form.stockControl}
          />
        </Field>

        <Field label="Imagen (URL)">
          <input
            className={inputClass}
            value={form.imageUrl}
            onChange={(e) => set("imageUrl", e.target.value)}
            placeholder="https://…"
          />
        </Field>

        <div className="flex flex-wrap gap-5 sm:col-span-2">
          <Toggle
            checked={form.stockControl}
            onChange={(v) => {
              set("stockControl", v);
              if (!v) set("stock", "0");
            }}
            label="Controlar stock"
          />
          <Toggle
            checked={form.isAvailable}
            onChange={(v) => set("isAvailable", v)}
            label="Disponible en la app"
          />
        </div>

        {error && (
          <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-800 sm:col-span-2">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}

function CategoryModal({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setName("");
  }, [open]);

  if (!open) return null;

  async function submit() {
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      await onSubmit(name);
    } catch {
      /* el padre muestra el error con toast */
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Nueva categoría"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={saving || !name.trim()} onClick={() => void submit()}>
            {saving ? "Creando…" : "Crear"}
          </Button>
        </>
      }
    >
      <Field label="Nombre" hint="p. ej. Entrantes, Platos fuertes, Bebidas">
        <input
          className={inputClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          autoFocus
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void submit();
            }
          }}
        />
      </Field>
    </Modal>
  );
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 text-sm font-semibold text-ink">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 items-center rounded-full transition ${
          checked ? "bg-ink" : "bg-line"
        }`}
      >
        <span
          className={`inline-block size-5 transform rounded-full bg-white shadow transition ${
            checked ? "translate-x-5.5" : "translate-x-0.5"
          }`}
        />
      </button>
      {label}
    </label>
  );
}

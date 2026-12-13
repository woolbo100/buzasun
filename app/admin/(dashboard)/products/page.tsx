'use client';

import { useState, useEffect } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { 
  Package, Plus, ExternalLink, CheckCircle2, XCircle, 
  Trash2, Pencil, Upload, Image as ImageIcon, Loader2, 
  ChevronRight, Info, Eye, EyeOff, LayoutGrid, Truck,
  Settings, Layers, AlignLeft
} from "lucide-react";
import Image from "next/image";
import EbookBundleManager from "@/components/admin/EbookBundleManager";
import ProductOptionsAddonsEditor from "@/components/admin/ProductOptionsAddonsEditor";
import ProductRecommendationsEditor from "@/components/admin/ProductRecommendationsEditor";
import AdminDateTimeInput from "@/components/admin/AdminDateTimeInput";
import { isoToKstDateTimeLocal, kstDateTimeLocalToIso, resolveEffectiveProductPricing } from "@/lib/pricing";

export default function AdminProductsPage() {
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isDetailPathManual, setIsDetailPathManual] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isGalleryUploading, setIsGalleryUploading] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // 상품 등록 폼 상태 (개선 지침 반영)
  const [formData, setFormData] = useState({
    name: "",
    slug: "",
    product_id: "",
    type: "physical",
    category: "ENERGY CARE",
    price: 0,
    sale_price: "" as string | number,
    is_sale_active: false,
    sale_start_at: "",
    sale_end_at: "",
    short_description: "",
    description: "",
    main_image: "",
    gallery_images: [] as string[],
    is_active: true,
    featured: false,
    requires_shipping: false,
    requires_partner_info: false,
    in_stock: true,
    sort_order: 0,
    detail_path: "",
    checkout_path: "",
    use_options: false,
    option_name: "",
    option_values: "",
    payment_name: ""
  });

  const fetchProducts = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('products')
        .select('*')
        .order('sort_order', { ascending: true });

      if (error) throw error;
      setProducts(data || []);
    } catch (err: any) {
      console.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProducts();
  }, []);

  // 신규 등록 시에만 상품 유형과 슬러그에 맞는 기본 경로 자동 생성 (기존 상품 수정·수동 지정 경로는 덮어쓰지 않음)
  useEffect(() => {
    if (editingId || isDetailPathManual) return;
    const slug = formData.slug.trim();
    if (slug) {
      const basePrefix = formData.type === 'physical' ? '/shop' : '/reports';
      setFormData(prev => ({
        ...prev,
        detail_path: `${basePrefix}/${slug}`,
        checkout_path: `/checkout?productId=${slug}`
      }));
    }
  }, [formData.slug, formData.type, editingId, isDetailPathManual]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.slug || !formData.name || formData.price <= 0) {
      alert("상품명, 슬러그, 기본 판매가격은 필수 입력 사항입니다.");
      return;
    }

    const parsedSalePrice =
      formData.sale_price === "" || formData.sale_price === null
        ? null
        : Number(formData.sale_price);

    if (parsedSalePrice !== null) {
      if (!Number.isInteger(parsedSalePrice) || parsedSalePrice <= 0 || parsedSalePrice >= formData.price) {
        alert(`할인 판매가격(${parsedSalePrice}원)은 기본 판매가격(${formData.price.toLocaleString()}원)보다 낮은 1원 이상의 정수여야 합니다. 기본가를 낮추려면 할인가도 함께 낮추거나 비워 주세요.`);
        return;
      }
    }
    if (formData.is_sale_active && parsedSalePrice === null) {
      alert("할인을 활성화하려면 할인 판매가격을 입력해 주세요.");
      return;
    }

    const saleStartIso = kstDateTimeLocalToIso(formData.sale_start_at);
    const saleEndIso = kstDateTimeLocalToIso(formData.sale_end_at);
    if (saleStartIso && saleEndIso && Date.parse(saleEndIso) <= Date.parse(saleStartIso)) {
      alert("할인 종료 일시는 시작 일시보다 이후여야 합니다.");
      return;
    }

    try {
      setIsSubmitting(true);
      
      const payload = {
        name: formData.name,
        slug: formData.slug,
        product_id: formData.product_id || formData.slug,
        type: formData.type,
        category: formData.category,
        price: formData.price,
        sale_price: parsedSalePrice,
        is_sale_active: formData.is_sale_active,
        sale_start_at: saleStartIso,
        sale_end_at: saleEndIso,
        short_description: formData.short_description,
        description: formData.description,
        main_image: formData.main_image,
        gallery_images: formData.gallery_images,
        is_active: formData.is_active,
        featured: formData.featured,
        requires_shipping: formData.requires_shipping,
        requires_partner_info: formData.type === 'digital_report' ? Boolean(formData.requires_partner_info) : false,
        in_stock: formData.in_stock,
        sort_order: formData.sort_order,
        detail_path: formData.detail_path,
        checkout_path: formData.checkout_path,
        options: formData.use_options ? [
          {
            name: formData.option_name,
            values: formData.option_values.split(',').map(v => v.trim()).filter(v => v !== "")
          }
        ] : [],
        payment_name: formData.payment_name
      };

      if (editingId) {
        const { error } = await supabase
          .from('products')
          .update(payload)
          .eq('id', editingId);
        
        if (error) throw error;
        void triggerProductIndexNow({
          detailPath: formData.detail_path,
          slug: formData.slug,
          type: formData.type,
        });
        alert("상품 정보가 수정되었습니다.");
      } else {
        const { error } = await supabase
          .from('products')
          .insert([payload]);
          
        if (error) throw error;
        if (formData.is_active) {
          void triggerProductIndexNow({
            detailPath: formData.detail_path,
            slug: formData.slug,
            type: formData.type,
          });
        }
        alert("상품이 등록되었습니다.");
      }

      closeForm();
      fetchProducts();
    } catch (err: any) {
      alert("저장 실패: DB 컬럼이 존재하지 않거나 데이터 형식이 올바르지 않습니다. (SQL 스크립트 실행 확인 필요)\n\n에러내용: " + err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const triggerProductIndexNow = async (info: {
    detailPath?: string | null;
    slug?: string | null;
    type?: string | null;
  }) => {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (!token) return;

      const isDigital =
        info.type === 'digital_report' ||
        info.type === 'digital_ebook' ||
        info.type === 'digital_bundle';
      const hubPath = isDigital ? '/reports' : '/shop';
      const cleanSlug = String(info.slug || '').trim();
      const detailPath =
        info.detailPath && String(info.detailPath).startsWith('/')
          ? String(info.detailPath).trim()
          : cleanSlug
            ? `${hubPath}/${encodeURIComponent(cleanSlug)}`
            : '';

      const urls = [detailPath, hubPath].filter(Boolean);
      if (urls.length === 0) return;

      await fetch('/api/admin/seo/indexnow', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ urls }),
      });
    } catch {
      // IndexNow 오류는 기존 상품 저장/삭제 흐름에 영향을 주지 않음
    }
  };

  const closeForm = () => {
    setIsFormOpen(false);
    setEditingId(null);
    setIsDetailPathManual(false);
    setFormData({
      name: "",
      slug: "",
      product_id: "",
      type: "physical",
      category: "ENERGY CARE",
      price: 0,
    sale_price: "" as string | number,
    is_sale_active: false,
    sale_start_at: "",
    sale_end_at: "",
      short_description: "",
      description: "",
      main_image: "",
      gallery_images: [],
      is_active: true,
      featured: false,
      requires_shipping: false,
    requires_partner_info: false,
      in_stock: true,
      sort_order: 0,
      detail_path: "",
      checkout_path: "",
      use_options: false,
      option_name: "",
      option_values: "",
      payment_name: "",
    });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, field: 'main' | 'gallery') => {
    const inputEl = e.target;
    const files = inputEl.files;
    if (!files || files.length === 0) return;

    try {
      if (field === 'main') setIsUploading(true);
      else setIsGalleryUploading(true);

      const uploadedUrls: string[] = [];
      const extToMime: Record<string, string> = {
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        png: 'image/png',
        webp: 'image/webp',
      };

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const fileExt = (file.name.split('.').pop() || '').toLowerCase();
        const resolvedMime = extToMime[fileExt] || (file.type && file.type.startsWith('image/') ? file.type : '');
        const isAllowedType = ['image/jpeg', 'image/png', 'image/webp'].includes(resolvedMime);

        if (!isAllowedType) {
          throw new Error(`JPG, PNG, WEBP 이미지 파일만 업로드할 수 있습니다. (${file.name})`);
        }
        if (file.size > 10 * 1024 * 1024) {
          throw new Error(`이미지 파일 용량은 10MB 이하만 업로드할 수 있습니다. (${file.name})`);
        }

        const safeExt = fileExt && extToMime[fileExt] ? fileExt : 'png';
        const fileName = `${Math.random().toString(36).substring(2)}-${Date.now()}.${safeExt}`;
        const filePath = `products/${fileName}`;

        const { error: uploadError } = await supabase.storage
          .from('product-images')
          .upload(filePath, file, {
            contentType: resolvedMime,
            upsert: false,
          });

        if (uploadError) {
          throw new Error(`Storage 업로드 실패: ${uploadError.message}`);
        }

        const { data: { publicUrl } } = supabase.storage
          .from('product-images')
          .getPublicUrl(filePath);

        if (!publicUrl || !publicUrl.startsWith('https://')) {
          throw new Error('업로드된 이미지의 공개 URL을 생성하지 못했습니다.');
        }

        uploadedUrls.push(publicUrl);
      }

      if (field === 'main' && uploadedUrls[0]) {
        setFormData(prev => ({ ...prev, main_image: uploadedUrls[0] }));
      } else if (field === 'gallery' && uploadedUrls.length > 0) {
        setFormData(prev => ({ ...prev, gallery_images: [...prev.gallery_images, ...uploadedUrls] }));
      }

      alert(field === 'main' ? "대표 이미지가 성공적으로 업로드되었습니다." : "이미지가 성공적으로 업로드되었습니다.");
    } catch (err: any) {
      alert("이미지 업로드 실패 (기존 이미지는 그대로 유지됩니다): " + (err?.message || "알 수 없는 오류"));
    } finally {
      inputEl.value = '';
      setIsUploading(false);
      setIsGalleryUploading(false);
    }
  };

  const removeGalleryImage = (index: number) => {
    setFormData(prev => ({
      ...prev,
      gallery_images: prev.gallery_images.filter((_, i) => i !== index)
    }));
  };

  const openEditForm = (product: any) => {
    setFormData({
      name: product.name,
      slug: product.slug,
      product_id: product.product_id || product.slug,
      type: product.type || "physical",
      category: product.category || "ENERGY CARE",
      price: product.price,
      sale_price: product.sale_price ?? "",
      is_sale_active: Boolean(product.is_sale_active),
      sale_start_at: isoToKstDateTimeLocal(product.sale_start_at),
      sale_end_at: isoToKstDateTimeLocal(product.sale_end_at),
      short_description: product.short_description || "",
      description: product.description || "",
      main_image: product.main_image || "",
      gallery_images: product.gallery_images || [],
      is_active: product.is_active,
      featured: product.featured,
      requires_shipping: product.requires_shipping || false,
      requires_partner_info: Boolean((product as { requires_partner_info?: boolean }).requires_partner_info),
      in_stock: product.in_stock ?? true,
      sort_order: product.sort_order || 0,
      detail_path: product.detail_path || `${(product.type || 'physical') === 'physical' ? '/shop' : '/reports'}/${product.slug}`,
      checkout_path: product.checkout_path || `/checkout?productId=${product.slug}`,
      use_options: Array.isArray(product.options) && product.options.length > 0,
      option_name: product.options?.[0]?.name || "",
      option_values: product.options?.[0]?.values?.join(", ") || "",
      payment_name: product.payment_name || ""
    });
    setEditingId(product.id);
    setIsDetailPathManual(true);
    setIsFormOpen(true);
  };

  const handleToggleActive = async (product: any) => {
    const nextActive = !product.is_active;
    const actionLabel = nextActive ? '판매 중(활성)' : '비활성(판매 중지)';
    if (!confirm(`'${product.name?.trim()}' 상품을 [${actionLabel}] 상태로 변경하시겠습니까?`)) return;

    try {
      setTogglingId(product.id);
      const { error } = await supabase
        .from('products')
        .update({ is_active: nextActive })
        .eq('id', product.id);

      if (error) throw error;
      setProducts(prev => prev.map(p => p.id === product.id ? { ...p, is_active: nextActive } : p));
      void triggerProductIndexNow({
        detailPath: product.detail_path,
        slug: product.slug || product.product_id,
        type: product.type,
      });
      alert(`'${product.name?.trim()}' 상품이 [${actionLabel}] 상태로 변경되었습니다.`);
    } catch (err: any) {
      alert("상태 변경 실패: " + (err?.message || "권한 또는 네트워크 상태를 확인해주세요."));
    } finally {
      setTogglingId(null);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`'${name}' 상품을 영구 삭제하시겠습니까?\n(판매만 중단하려면 삭제 대신 [비활성] 버튼을 사용해 주세요.)`)) return;

    try {
      const targetProduct = products.find(p => p.id === id);
      const { error } = await supabase.from('products').delete().eq('id', id);
      if (error) throw error;
      if (targetProduct?.is_active !== false) {
        void triggerProductIndexNow({
          detailPath: targetProduct?.detail_path,
          slug: targetProduct?.slug || targetProduct?.product_id,
          type: targetProduct?.type,
        });
      }
      alert("상품이 삭제되었습니다.");
      fetchProducts();
    } catch (err: any) {
      alert("삭제 실패: " + err.message);
    }
  };

  return (
    <main className="p-6 md:p-10 space-y-8 bg-[#0a0514] min-h-screen text-white">
      {/* Header */}
      <section className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
        <div>
          <h1 className="text-3xl md:text-4xl font-bold flex items-center gap-3 font-elegant">
            <Package className="text-accent-gold" /> 상품 통합 관리
          </h1>
          <p className="text-white/50 mt-2 font-light">
            실물 상품부터 디지털 리포트까지 체계적으로 관리하세요.
          </p>
        </div>
        <button 
          onClick={() => setIsFormOpen(true)}
          className="rounded-xl bg-gradient-to-r from-accent-gold to-[#BA8D7E] px-8 py-4 text-[#2D0A1E] font-bold shadow-lg flex items-center gap-2 hover:scale-105 transition-all"
        >
          <Plus className="w-5 h-5" /> 새 상품 등록하기
        </button>
      </section>

      {/* Stats/Filter (Optional) */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {[
          { label: '전체 상품', value: products.length, icon: Package },
          { label: '실물 상품', value: products.filter(p => p.type === 'physical').length, icon: Truck },
          { label: '디지털 리포트', value: products.filter(p => p.type?.includes('report')).length, icon: AlignLeft },
          { label: '비활성 상품', value: products.filter(p => !p.is_active).length, icon: EyeOff },
        ].map((stat, i) => (
          <div key={i} className="gungjung-glass p-6 border-white/5 flex items-center justify-between">
            <div>
              <p className="text-xs text-white/40 uppercase tracking-widest mb-1">{stat.label}</p>
              <p className="text-2xl font-bold text-accent-gold">{stat.value}</p>
            </div>
            <stat.icon className="w-8 h-8 text-white/10" />
          </div>
        ))}
      </div>

      {/* Product List Table-like Grid */}
      <div className="gungjung-glass overflow-hidden border-white/5">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-white/5 text-[10px] uppercase tracking-[0.2em] text-white/40">
                <th className="px-6 py-4">상품 정보</th>
                <th className="px-6 py-4">유형/카테고리</th>
                <th className="px-6 py-4">가격</th>
                <th className="px-6 py-4">노출/재고</th>
                <th className="px-6 py-4 text-right">관리</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {loading ? (
                <tr><td colSpan={5} className="py-20 text-center text-accent-gold animate-pulse">로딩 중...</td></tr>
              ) : products.length === 0 ? (
                <tr><td colSpan={5} className="py-20 text-center text-white/20">등록된 상품이 없습니다.</td></tr>
              ) : (
                products.map((product) => (
                  <tr key={product.id} className="hover:bg-white/[0.02] transition-colors group">
                    <td className="px-6 py-6">
                      <div className="flex items-center gap-4">
                        <div className="relative w-12 h-16 rounded-lg overflow-hidden bg-white/5 border border-white/10 shrink-0">
                          {product.main_image ? (
                            <Image src={product.main_image} alt={product.name} fill className="object-cover" />
                          ) : (
                            <ImageIcon className="w-full h-full p-3 text-white/10" />
                          )}
                        </div>
                        <div>
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-[10px] font-mono text-accent-gold/60 uppercase">{product.slug}</span>
                            {product.featured && <span className="bg-accent-gold/20 text-accent-gold text-[8px] px-1.5 py-0.5 rounded border border-accent-gold/30 uppercase">Featured</span>}
                          </div>
                          <h3 className="text-base font-bold text-white leading-none">{product.name}</h3>
                          {product.payment_name && (
                            <p className="text-[10px] text-accent-gold/60 mt-1 font-medium">결제명: {product.payment_name}</p>
                          )}
                          <p className="text-[11px] text-white/30 mt-1 line-clamp-1">{product.short_description}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-6">
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5">
                          {product.type === 'physical' ? <Truck className="w-3 h-3 text-blue-400" /> : <AlignLeft className="w-3 h-3 text-purple-400" />}
                          <span className="text-xs text-white/60">{product.type?.replace('_', ' ')}</span>
                        </div>
                        <p className="text-[10px] text-accent-gold/40 font-bold">{product.category}</p>
                      </div>
                    </td>
                    <td className="px-6 py-6">
                      {(() => {
                        const pr = resolveEffectiveProductPricing(product);
                        const statusMap: Record<string, { label: string; cls: string }> = {
                          none: { label: '할인 미적용', cls: 'text-white/40 border-white/10 bg-white/5' },
                          scheduled: { label: '할인 예정', cls: 'text-sky-300 border-sky-500/30 bg-sky-500/10' },
                          active: { label: `할인 진행 중 (${pr.discountPercent}%↓)`, cls: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/15' },
                          ended: { label: '할인 종료', cls: 'text-amber-300 border-amber-500/30 bg-amber-500/10' },
                        };
                        const st = statusMap[pr.saleStatus] || statusMap.none;
                        return (
                          <div className="space-y-1">
                            {pr.isSaleApplied ? (
                              <div className="flex items-baseline gap-2">
                                <span className="text-xs text-white/40 line-through">₩{pr.basePrice.toLocaleString()}</span>
                                <span className="text-base font-bold text-emerald-300">₩{pr.effectivePrice.toLocaleString()}</span>
                              </div>
                            ) : (
                              <p className="text-base font-bold text-white">₩{pr.basePrice.toLocaleString()}</p>
                            )}
                            <span className={`inline-block text-[10px] px-2 py-0.5 rounded border ${st.cls}`}>
                              {st.label}
                            </span>
                          </div>
                        );
                      })()}
                    </td>
                    <td className="px-6 py-6">
                      <div className="flex items-center gap-3 flex-wrap">
                        {product.is_active ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-green-500/15 text-green-400 border border-green-500/30">
                            <Eye className="w-3.5 h-3.5" /> 판매 중
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            <EyeOff className="w-3.5 h-3.5" /> 비활성
                          </span>
                        )}
                        <span className={`text-[10px] px-2 py-0.5 rounded border ${product.in_stock ? 'border-accent-gold/30 text-accent-gold/80 bg-accent-gold/5' : 'border-white/10 text-white/30 bg-white/5'}`}>
                          {product.in_stock ? '재고 있음' : '품절'}
                        </span>
                      </div>
                    </td>
                    <td className="px-6 py-6 text-right">
                      <div className="flex justify-end items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleActive(product)}
                          disabled={togglingId === product.id}
                          title={product.is_active ? '고객 사이트에서 숨기기 (비활성화)' : '고객 사이트에 다시 노출하기 (활성화)'}
                          className={`px-3 py-2 rounded-lg border text-[11px] font-bold transition-all disabled:opacity-50 whitespace-nowrap ${
                            product.is_active
                              ? 'bg-amber-500/10 border-amber-500/30 text-amber-300 hover:bg-amber-500/20'
                              : 'bg-green-500/10 border-green-500/30 text-green-400 hover:bg-green-500/20'
                          }`}
                        >
                          {togglingId === product.id ? '변경 중...' : (product.is_active ? '비활성화' : '다시 판매')}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditForm(product)}
                          title="상품 수정"
                          className="p-2 rounded-lg bg-white/5 border border-white/10 hover:border-accent-gold/50 text-white/60 hover:text-accent-gold transition-all"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(product.id, product.name)}
                          title="상품 영구 삭제"
                          className="p-2 rounded-lg bg-white/5 border border-white/10 hover:border-red-500/50 text-white/40 hover:text-red-400 transition-all"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <EbookBundleManager onProductsChanged={fetchProducts} />

      {/* [모달] 상품 등록/수정 폼 */}
      {isFormOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-xl">
          <div className="w-full max-w-4xl rounded-[40px] border border-white/10 bg-[#0a0514] shadow-2xl relative max-h-[90vh] flex flex-col">
            
            {/* Modal Header */}
            <div className="p-8 border-b border-white/5 flex items-center justify-between">
              <div>
                <h2 className="text-2xl font-bold font-elegant flex items-center gap-3">
                  <div className="p-2 rounded-xl bg-accent-gold/10">
                    {editingId ? <Pencil className="w-6 h-6 text-accent-gold" /> : <Plus className="w-6 h-6 text-accent-gold" />}
                  </div>
                  {editingId ? "상품 정보 수정" : "새로운 상품 등록"}
                </h2>
                <p className="text-white/40 text-sm mt-1">{formData.name || '새 상품 정보를 입력하세요.'}</p>
              </div>
              <button onClick={closeForm} className="p-2 hover:bg-white/5 rounded-full text-white/40 transition-colors">
                <XCircle className="w-8 h-8" />
              </button>
            </div>

            {/* Modal Body - Scrolled Form */}
            <div className="flex-1 overflow-y-auto p-8 space-y-12 custom-scrollbar">
              <form id="product-form" onSubmit={handleSubmit} className="space-y-12">
                
                {/* [기본 정보] */}
                <div className="space-y-6">
                  <div className="flex items-center gap-2 text-accent-gold border-l-2 border-accent-gold pl-4">
                    <Info className="w-5 h-5" />
                    <span className="font-bold tracking-widest text-sm">기본 정보</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    <div className="space-y-2">
                      <label className="text-[11px] text-white/40 uppercase font-bold tracking-tighter">상품명 (Title) *</label>
                      <input type="text" required value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 focus:border-accent-gold/50 outline-none" placeholder="예: 미스하이랜더 플러스" />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[11px] text-white/40 uppercase font-bold tracking-tighter">슬러그 (Slug) *</label>
                      <input type="text" required value={formData.slug} onChange={e => setFormData({...formData, slug: e.target.value})}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 focus:border-accent-gold/50 outline-none" placeholder="예: miss-highlander" />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[11px] text-white/40 uppercase font-bold tracking-tighter">상품 ID (product_id)</label>
                      <input type="text" value={formData.product_id} onChange={e => setFormData({...formData, product_id: e.target.value})}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 focus:border-accent-gold/50 outline-none" placeholder={formData.slug || "미입력 시 슬러그와 동일"} />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[11px] text-white/40 uppercase font-bold tracking-tighter">상품 유형 (Type) *</label>
                      <select value={formData.type} onChange={e => setFormData({...formData, type: e.target.value})}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:border-accent-gold/50 focus:outline-none">
                        <option value="digital_ebook">Digital E-book (전자책)</option>
                        <option value="digital_bundle">Digital Bundle (전자책 번들)</option>
                        <option value="digital_report">Digital Report (리포트)</option>
                        <option value="physical">Physical (실물 상품)</option>
                      </select>
                    </div>
                    <div className="space-y-2">
                      <label className="text-[11px] text-white/40 uppercase font-bold tracking-tighter">카테고리 (Category) *</label>
                      <select value={formData.category} onChange={e => setFormData({...formData, category: e.target.value})}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:border-accent-gold/50 focus:outline-none">
                        <option value="PREMIUM REPORT">PREMIUM REPORT</option>
                        <option value="SECRET METHOD">SECRET METHOD</option>
                        <option value="ENERGY CARE">ENERGY CARE</option>
                        <option value="PRIVATE OBJECT">PRIVATE OBJECT</option>
                      </select>
                    </div>
                    <div className="space-y-2">
                      <label className="text-[11px] text-white/40 uppercase font-bold tracking-tighter">기본 판매가격 (Base Price) *</label>
                      <input type="number" required value={formData.price} onChange={e => setFormData({...formData, price: parseInt(e.target.value) || 0})}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 focus:border-accent-gold/50 outline-none text-accent-gold font-bold" />
                    </div>
                    <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-4">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-xs font-bold text-white">할인 가격 및 기간 설정 (선택)</p>
                          <p className="text-[10px] text-white/40">한국 시간(KST) 기준이며, 기간 미입력 시 상시 할인이 적용됩니다.</p>
                        </div>
                        <label className="inline-flex items-center gap-2 text-xs font-bold text-accent-gold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={formData.is_sale_active}
                            onChange={e => setFormData({ ...formData, is_sale_active: e.target.checked })}
                            className="w-4 h-4 accent-[#d4af37]"
                          />
                          <span>할인 적용</span>
                        </label>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-[10px] text-white/50">할인 판매가격 (원)</label>
                          <input
                            type="number"
                            min={1}
                            placeholder="예: 15000"
                            value={formData.sale_price}
                            onChange={e => setFormData({ ...formData, sale_price: e.target.value === '' ? '' : (parseInt(e.target.value) || 0) })}
                            className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-emerald-300 font-bold outline-none"
                          />
                        </div>
                        <div className="space-y-1 flex flex-col justify-end">
                          {(() => {
                            const preview = resolveEffectiveProductPricing({
                              price: formData.price,
                              sale_price: formData.sale_price === '' ? null : Number(formData.sale_price),
                              is_sale_active: formData.is_sale_active,
                              sale_start_at: kstDateTimeLocalToIso(formData.sale_start_at),
                              sale_end_at: kstDateTimeLocalToIso(formData.sale_end_at),
                            });
                            const rate =
                              formData.price > 0 && formData.sale_price !== '' && Number(formData.sale_price) < formData.price && Number(formData.sale_price) > 0
                                ? Math.round(((formData.price - Number(formData.sale_price)) / formData.price) * 100)
                                : 0;
                            const labelMap: Record<string, string> = {
                              none: '미적용',
                              scheduled: '예정',
                              active: '진행 중',
                              ended: '종료',
                            };
                            return (
                              <div className="text-xs px-3 py-2.5 rounded-xl bg-black/30 border border-white/10 text-white/80">
                                할인율 <strong>{rate}%</strong> · 상태 <strong>{labelMap[preview.saleStatus]}</strong>
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-[10px] text-white/60">할인 시작 일시 (KST, 선택)</label>
                          <AdminDateTimeInput
                            type="datetime-local"
                            sizeVariant="compact"
                            value={formData.sale_start_at}
                            onChange={e => setFormData({ ...formData, sale_start_at: e.target.value })}
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] text-white/60">할인 종료 일시 (KST, 선택)</label>
                          <AdminDateTimeInput
                            type="datetime-local"
                            sizeVariant="compact"
                            value={formData.sale_end_at}
                            onChange={e => setFormData({ ...formData, sale_end_at: e.target.value })}
                          />
                        </div>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <label className="text-[11px] text-white/40 uppercase font-bold tracking-tighter text-accent-gold">결제용 상품명 (Payment Name)</label>
                      <input type="text" value={formData.payment_name} onChange={e => setFormData({...formData, payment_name: e.target.value})}
                        className="w-full bg-white/5 border border-accent-gold/20 rounded-xl px-4 py-3 focus:border-accent-gold outline-none" placeholder="카드 결제창에 표시될 이름 (예: 프리미엄 관계회복 가이드북)" />
                      <p className="text-[9px] text-accent-gold/40 mt-1">※ 카드사/PG사 결제창에 표시되는 이름입니다. 브랜드 감성과 승인 안정성을 고려해 작성하세요.</p>
                    </div>
                  </div>
                </div>

                {/* [옵션 설정] */}
                <div className="space-y-6">
                  <div className="flex items-center gap-2 text-accent-gold border-l-2 border-accent-gold pl-4">
                    <Layers className="w-5 h-5" />
                    <span className="font-bold tracking-widest text-sm">심플 옵션 설정</span>
                  </div>
                  <div className="gungjung-glass p-6 border-white/5 space-y-6 bg-white/[0.02]">
                    <div className="flex items-center justify-between">
                      <div className="space-y-1">
                        <p className="text-sm font-bold">옵션 사용 여부</p>
                        <p className="text-[10px] text-white/30">상품에 선택 옵션(예: 색상, 사이즈)을 추가합니다.</p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-[10px] text-white/40 uppercase font-mono">{formData.use_options ? "ON" : "OFF"}</span>
                        <input 
                          type="checkbox" 
                          className="w-6 h-6 rounded-lg accent-accent-gold cursor-pointer" 
                          checked={formData.use_options} 
                          onChange={e => setFormData({...formData, use_options: e.target.checked})} 
                        />
                      </div>
                    </div>

                    {formData.use_options && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-6 border-t border-white/5 animate-in fade-in slide-in-from-top-2 duration-500">
                        <div className="space-y-2">
                          <label className="text-[11px] text-white/40 uppercase font-bold tracking-tighter">옵션명</label>
                          <input 
                            type="text" 
                            value={formData.option_name} 
                            onChange={e => setFormData({...formData, option_name: e.target.value})}
                            className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 focus:border-accent-gold/50 outline-none" 
                            placeholder="예) 색상" 
                          />
                        </div>
                        <div className="space-y-2">
                          <label className="text-[11px] text-white/40 uppercase font-bold tracking-tighter">옵션값 (콤마로 구분)</label>
                          <input 
                            type="text" 
                            value={formData.option_values} 
                            onChange={e => setFormData({...formData, option_values: e.target.value})}
                            className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 focus:border-accent-gold/50 outline-none" 
                            placeholder="예) Pink, Purple" 
                          />
                          <p className="text-[9px] text-white/20 mt-1">※ 여러 값을 입력할 때는 콤마(,)를 사용하세요. (Pink, Purple)</p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* [신규 상품 옵션(추가금액·품절) 및 추가 구매 상품 관리 - 기존 상품 수정 시] */}
                {editingId ? (
                  <>
                    <ProductOptionsAddonsEditor productId={editingId} />
                    <ProductRecommendationsEditor productId={editingId} />
                  </>
                ) : (
                  <div className="p-4 rounded-xl bg-white/[0.02] border border-white/10 text-xs text-white/40">
                    ※ 신규 상품을 먼저 등록한 뒤 수정 화면에서 옵션 추가 금액, 추가 구매 상품 및 추천 상품 연결을 자유롭게 설정할 수 있습니다.
                  </div>
                )}

                {/* [설명 정보] */}
                <div className="space-y-6">
                  <div className="flex items-center gap-2 text-accent-gold border-l-2 border-accent-gold pl-4">
                    <AlignLeft className="w-5 h-5" />
                    <span className="font-bold tracking-widest text-sm">설명 정보</span>
                  </div>
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <label className="text-[11px] text-white/40 uppercase font-bold tracking-tighter">짧은 설명 (Short Description)</label>
                      <input type="text" value={formData.short_description} onChange={e => setFormData({...formData, short_description: e.target.value})}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 focus:border-accent-gold/50 outline-none" placeholder="상품 카드에 노출되는 한 줄 설명" />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[11px] text-white/40 uppercase font-bold tracking-tighter">상세 설명 (Detailed Description)</label>
                      <textarea rows={5} value={formData.description} onChange={e => setFormData({...formData, description: e.target.value})}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-4 focus:border-accent-gold/50 outline-none resize-none" placeholder="상세페이지에 노출될 내용을 입력하세요." />
                    </div>
                  </div>
                </div>

                {/* [이미지 관리] */}
                <div className="space-y-6">
                  <div className="flex items-center gap-2 text-accent-gold border-l-2 border-accent-gold pl-4">
                    <ImageIcon className="w-5 h-5" />
                    <span className="font-bold tracking-widest text-sm">이미지 관리</span>
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
                    {/* Main Image */}
                    <div className="space-y-4">
                      <label className="text-[11px] text-white/40 uppercase font-bold tracking-tighter block">대표 이미지 (Main Image)</label>
                      <label
                        htmlFor="main-upload"
                        className="relative aspect-[3/4] max-w-[240px] rounded-2xl overflow-hidden border-2 border-dashed border-white/20 hover:border-accent-gold/60 bg-white/5 hover:bg-white/10 flex items-center justify-center group/main cursor-pointer transition-all"
                      >
                        {formData.main_image ? (
                          <>
                            <Image src={formData.main_image} alt="Main" fill className="object-cover" />
                            <div className="absolute inset-0 bg-black/50 opacity-0 group-hover/main:opacity-100 transition-opacity flex items-center justify-center p-4">
                              <span className="bg-white/20 px-4 py-2 rounded-lg text-xs font-bold backdrop-blur-md text-white">
                                대표 이미지 변경
                              </span>
                            </div>
                          </>
                        ) : (
                          <div className="text-center p-5 space-y-2">
                            <Upload className="w-8 h-8 text-accent-gold/70 mx-auto" />
                            <p className="text-xs font-semibold text-white/70">클릭하여 대표 이미지 선택</p>
                            <p className="text-[10px] text-white/35">JPG, PNG, WEBP 지원</p>
                          </div>
                        )}
                        {isUploading && (
                          <div className="absolute inset-0 bg-black/70 flex flex-col items-center justify-center gap-2">
                            <Loader2 className="w-6 h-6 text-accent-gold animate-spin" />
                            <span className="text-[11px] text-accent-gold font-semibold">업로드 중...</span>
                          </div>
                        )}
                      </label>
                      <input
                        type="file"
                        id="main-upload"
                        className="hidden"
                        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                        disabled={isUploading}
                        onChange={e => handleFileUpload(e, 'main')}
                      />
                      <div className="flex items-center gap-3 max-w-[240px]">
                        <label
                          htmlFor="main-upload"
                          className="flex-1 text-center cursor-pointer px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white transition-all"
                        >
                          {isUploading ? '업로드 중...' : (formData.main_image ? '이미지 변경' : '이미지 업로드')}
                        </label>
                      </div>
                    </div>

                    {/* Gallery Images */}
                    <div className="space-y-4">
                      <label className="text-[11px] text-white/40 uppercase font-bold tracking-tighter block">추가 갤러리 이미지 (Gallery)</label>
                      <div className="grid grid-cols-3 gap-3 mb-4">
                        {formData.gallery_images.map((url, idx) => (
                          <div key={idx} className="relative aspect-square rounded-lg overflow-hidden group/gal">
                            <Image src={url} alt={`Gallery ${idx}`} fill className="object-cover" />
                            <button type="button" onClick={() => removeGalleryImage(idx)}
                              className="absolute top-1 right-1 w-6 h-6 rounded-full bg-red-500 text-white flex items-center justify-center opacity-0 group-hover/gal:opacity-100 transition-opacity">
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                        <label className="aspect-square rounded-lg border border-dashed border-white/20 bg-white/5 flex flex-col items-center justify-center cursor-pointer hover:bg-white/10 transition-all">
                          <Plus className="w-5 h-5 text-white/30" />
                          <span className="text-[8px] text-white/20 mt-1 uppercase">Add Image</span>
                          <input type="file" multiple className="hidden" accept="image/*" onChange={e => handleFileUpload(e, 'gallery')} />
                        </label>
                      </div>
                      {isGalleryUploading && <p className="text-[10px] text-accent-gold animate-pulse">추가 이미지 업로드 중...</p>}
                    </div>
                  </div>
                </div>

                {/* [노출 및 배송 설정] */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-10 pt-10 border-t border-white/5">
                  {/* 노출 설정 */}
                  <div className="space-y-6">
                    <div className="flex items-center gap-2 text-accent-gold border-l-2 border-accent-gold pl-4">
                      <Settings className="w-5 h-5" />
                      <span className="font-bold tracking-widest text-sm">노출 설정</span>
                    </div>
                    <div className="grid grid-cols-1 gap-4">
                      {[
                        { key: 'is_active', label: '상품 판매 활성화 (isActive)', desc: '체크 해제 시 고객에게 노출되지 않습니다.' },
                        { key: 'featured', label: '추천 상품 설정 (Featured)', desc: '메인 페이지의 추천 영역에 노출됩니다.' },
                        { key: 'in_stock', label: '재고 있음 (In Stock)', desc: '품절 여부를 관리합니다.' },
                      ].map((toggle) => (
                        <div key={toggle.key} className="flex items-center justify-between p-4 rounded-2xl bg-white/[0.02] border border-white/5">
                          <div className="space-y-0.5">
                            <p className="text-sm font-bold">{toggle.label}</p>
                            <p className="text-[10px] text-white/30">{toggle.desc}</p>
                          </div>
                          <input type="checkbox" className="w-6 h-6 rounded-lg accent-accent-gold" checked={(formData as any)[toggle.key]} onChange={e => setFormData({...formData, [toggle.key]: e.target.checked})} />
                        </div>
                      ))}
                      <div className="space-y-2 p-4">
                        <label className="text-[11px] text-white/40 uppercase font-bold tracking-tighter">정렬 순서 (Sort Order)</label>
                        <input type="number" value={formData.sort_order} onChange={e => setFormData({...formData, sort_order: parseInt(e.target.value) || 0})}
                          className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2 focus:border-accent-gold/50 outline-none" />
                      </div>
                    </div>
                  </div>

                  {/* 배송 및 경로 설정 */}
                  <div className="space-y-6">
                    <div className="flex items-center gap-2 text-accent-gold border-l-2 border-accent-gold pl-4">
                      <Truck className="w-5 h-5" />
                      <span className="font-bold tracking-widest text-sm">배송 및 자동 경로</span>
                    </div>
                    <div className="space-y-6">
                      <div className="flex items-center justify-between p-4 rounded-2xl bg-white/[0.02] border border-white/5">
                        <div className="space-y-0.5">
                          <p className="text-sm font-bold">배송 필요 (Requires Shipping)</p>
                          <p className="text-[10px] text-white/30">실물 상품일 경우 반드시 체크하세요.</p>
                        </div>
                        <input type="checkbox" className="w-6 h-6 rounded-lg accent-blue-400" checked={formData.requires_shipping} onChange={e => setFormData({...formData, requires_shipping: e.target.checked})} />
                      </div>

                      {formData.type === 'digital_report' && (
                        <div className="flex items-center justify-between p-4 rounded-2xl bg-white/[0.02] border border-white/5">
                          <div className="space-y-0.5">
                            <p className="text-sm font-bold">상대방 출생정보가 필요한 리포트</p>
                            <p className="text-[10px] text-white/30">궁합 등 상대방 생년월일이 필요한 리포트일 경우 체크하세요.</p>
                          </div>
                          <input
                            type="checkbox"
                            className="w-6 h-6 rounded-lg accent-purple-400"
                            checked={Boolean(formData.requires_partner_info)}
                            onChange={e => setFormData({ ...formData, requires_partner_info: e.target.checked })}
                          />
                        </div>
                      )}
                      
                      <div className="space-y-4 p-4 rounded-2xl bg-accent-gold/5 border border-accent-gold/10">
                        <div className="space-y-2">
                          <label className="text-[10px] text-accent-gold/60 uppercase font-bold tracking-tighter">상세페이지 경로 (Detail Path)</label>
                          <input
                            type="text"
                            value={formData.detail_path}
                            onChange={(e) => {
                              setIsDetailPathManual(true);
                              setFormData({ ...formData, detail_path: e.target.value });
                            }}
                            placeholder="예: /shop/my-product 또는 /reports/my-report"
                            className="w-full bg-black/25 border border-white/10 px-3 py-2 rounded-lg text-[11px] font-mono text-white/85 outline-none focus:border-accent-gold/50"
                          />
                          <p className="text-[9px] text-white/35">※ 기존 상품 수정 시 원래 경로가 유지되며, 필요 시 직접 수정할 수 있습니다.</p>
                        </div>
                        <div className="space-y-2">
                          <label className="text-[10px] text-accent-gold/60 uppercase font-bold tracking-tighter">예상 결제 연결 경로</label>
                          <div className="bg-black/20 p-2 rounded-lg text-[11px] font-mono text-white/40 truncate">{formData.checkout_path || "슬러그를 입력하세요"}</div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

              </form>
            </div>

            {/* Modal Footer */}
            <div className="p-8 border-t border-white/5 bg-white/[0.02] flex gap-4">
              <button type="button" onClick={closeForm}
                className="flex-1 py-4 rounded-2xl border border-white/10 bg-white/5 font-bold hover:bg-white/10 transition-all">
                취소
              </button>
              <button type="submit" form="product-form" disabled={isSubmitting}
                className="flex-[2] py-4 rounded-2xl bg-gradient-to-r from-accent-gold to-[#BA8D7E] text-[#2D0A1E] font-bold hover:scale-[1.02] transition-all disabled:opacity-50">
                {isSubmitting ? "저장 중..." : (editingId ? "상품 정보 수정 완료" : "신규 상품 등록하기")}
              </button>
            </div>
          </div>
        </div>
      )}

      <style jsx global>{`
        .custom-scrollbar::-webkit-scrollbar { width: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: rgba(255, 255, 255, 0.02); }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(230, 190, 138, 0.2); border-radius: 10px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: rgba(230, 190, 138, 0.4); }
      `}</style>
    </main>
  );
}

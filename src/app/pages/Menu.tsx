import { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAppStore, type Product } from '../store';
import { Minus, Plus, Search, SlidersHorizontal, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { ImageWithFallback } from '../components/figma/ImageWithFallback';
import { DrinkCustomizationModal } from '../components/DrinkCustomizationModal';
import type { DrinkCustomization } from '../store';
import { ExpandableDescription } from '../components/ui/ExpandableDescription';
import { Footer } from '../components/Footer';

/* ─── font-role constants (matches theme.css) ─────────────────────────────── */
const F_DISPLAY = 'Poppins';   // main headings
const F_SCRIPT = 'Allura';    // tagline & handwritten notes
const F_BODY = 'Inter';     // body paragraphs
const F_PRODUCT = 'Poppins';   // product names

const CATEGORY_ORDER = ['Pastry', 'Beverage', 'Rice Meal', 'Merchandise'] as const;

const normalizeCategory = (category: string) => {
  const normalized = category.trim().toLowerCase();

  if (normalized === 'coffee' || normalized === 'non-coffee' || normalized === 'non - coffee' || normalized === 'tea' || normalized === 'beverage') {
    return 'Beverage';
  }
  if (normalized === 'pastries' || normalized === 'pastry') {
    return 'Pastry';
  }
  if (normalized === 'rice meal' || normalized === 'rice meals') {
    return 'Rice Meal';
  }
  if (normalized === 'merch' || normalized === 'merchandise') {
    return 'Merchandise';
  }

  return category;
};

interface SortOption {
  label: string;
  value: 'none' | 'price-low' | 'price-high' | 'name-asc' | 'name-desc' | 'popular';
}

const SortOption: React.FC<{ label: string; value: string; currentSort: string; onClick: () => void }> = ({
  label,
  value,
  currentSort,
  onClick,
}) => (
  <button
    onClick={onClick}
    className={`w-full px-4 py-2.5 rounded-xl text-sm transition-all text-left flex items-center justify-between ${currentSort === value
        ? 'bg-[#2D1B13]/10 text-[#2D1B13] font-semibold'
        : 'text-[#2D1B13]/60 hover:text-[#2D1B13] hover:bg-[#2D1B13]/5'
      }`}
  >
    <span>{label}</span>
    {currentSort === value && <span className="text-[#2D1B13] font-bold">✓</span>}
  </button>
);

export function Menu() {
  const [activeCategory, setActiveCategory] = useState('All Items');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'none' | 'price-low' | 'price-high' | 'name-asc' | 'name-desc' | 'popular'>('none');
  const [sortDropdownOpen, setSortDropdownOpen] = useState(false);
  const [customizingProduct, setCustomizingProduct] = useState<(Product & { displayName: string }) | null>(null);
  const sortDropdownRef = useRef<HTMLDivElement>(null);
  const { addToCart, cart, updateQuantity, products, getProductAvailability } = useAppStore();

  const categorizedProducts = products.map((item) => ({
    ...item,
    displayName:
      item.name?.trim() ||
      String((item as Product & { title?: string; product_name?: string }).title ?? '').trim() ||
      String((item as Product & { title?: string; product_name?: string }).product_name ?? '').trim() ||
      'Untitled item',
    displayCategory: normalizeCategory(item.category),
  }));

  const categorySet = new Set(categorizedProducts.map((item) => item.displayCategory));
  const orderedCategories = CATEGORY_ORDER.filter((category) => categorySet.has(category));
  const otherCategories = [...categorySet]
    .filter((category) => !CATEGORY_ORDER.includes(category as typeof CATEGORY_ORDER[number]))
    .sort((a, b) => a.localeCompare(b));
  const categories = ['All Items', ...orderedCategories, ...otherCategories];

  const handleAdd = (item: Product & { displayName: string }) => {
    if (!addToCart(item)) {
      toast.error(`${item.displayName} is out of stock.`);
      return;
    }
    toast.success(`${item.displayName} added to cart!`, {
      style: { background: '#F5EFE6', color: '#4D0E13', border: '1px solid rgba(77,14,19,0.1)' },
    });
  };

  const handleCustomAdd = (item: Product & { displayName: string }, customization: DrinkCustomization) => {
    if (!addToCart(item, customization)) {
      toast.error(`${item.displayName} is out of stock.`);
      return;
    }
    toast.success(`${item.displayName} customized and added to order!`, {
      style: { background: '#F5EFE6', color: '#4D0E13', border: '1px solid rgba(77,14,19,0.1)' },
    });
  };

  const getItemQuantity = (productId: string) =>
    cart
      .filter((entry) => entry.id === productId)
      .reduce((sum, entry) => sum + entry.quantity, 0);

  const handleDecrease = (item: Product & { displayName: string }) => {
    const target = cart.find((entry) => entry.id === item.id);
    if (!target) return;
    updateQuantity(target.cartItemId, target.quantity - 1);
  };

  let filteredItems = categorizedProducts.filter((item) => {
    const matchesCategory = activeCategory === 'All Items' || item.displayCategory === activeCategory;
    const matchesSearch = item.displayName.toLowerCase().includes(search.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  // Apply sorting
  if (sortBy !== 'none') {
    filteredItems = [...filteredItems].sort((a, b) => {
      switch (sortBy) {
        case 'price-low':
          return a.price - b.price;
        case 'price-high':
          return b.price - a.price;
        case 'name-asc':
          return a.displayName.localeCompare(b.displayName);
        case 'name-desc':
          return b.displayName.localeCompare(a.displayName);
        case 'popular':
          return 0; // Would need actual popularity data
        default:
          return 0;
      }
    });
  }

  const gridItems = filteredItems;

  const renderProductLayer = (item: typeof categorizedProducts[number]) => {
    const initials = item.displayName
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join('');

    if (item.image) {
      return (
        <ImageWithFallback
          src={item.image}
          alt={item.displayName}
          className="w-full h-full object-cover"
        />
      );
    }

    return (
      <div className="w-full h-full bg-gradient-to-br from-[#EADDD1] via-[#F5EFE6] to-[#D8C4AC] flex items-center justify-center text-[#4D0E13] font-serif text-2xl font-bold shadow-inner">
        {initials || '•'}
      </div>
    );
  };

  return (
    <div className="relative min-h-screen bg-[#F4EBE1] overflow-hidden">
      {/* BACKGROUND — fixed with overlay gradient */}
      <div className="fixed inset-0 w-full h-full bg-cover bg-center z-0">
        <div className="absolute inset-0 bg-gradient-to-b from-[#F4EBE1]/85 via-[#F4EBE1]/75 to-[#F4EBE1]/85" />
      </div>

      <div className="relative z-10 container mx-auto px-6 max-w-7xl pt-4 pb-32">
        {/* HEADER */}
        <div className="mb-10 flex flex-col gap-2">
          <h1
            style={{
              fontFamily: F_DISPLAY,
              fontWeight: 800,
              fontSize: 'clamp(2.5rem, 5vw, 4rem)',
              color: '#2D1B13',
              letterSpacing: '-0.01em',
            }}
          >
            Our Menu
          </h1>
          <p style={{ fontFamily: F_BODY, fontWeight: 400, fontSize: '0.85rem', color: '#2D1B13' }} className="opacity-60">
            Handcrafted with love, made for you.
          </p>
        </div>

        {/* FILTER & SEARCH BAR */}
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6 mb-8 pb-6">
          {/* Category filters — glassmorphic */}
          <div className="flex flex-wrap gap-2 w-full lg:w-auto">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setActiveCategory(cat)}
                className={`px-4 py-2 rounded-full text-xs font-semibold transition-all backdrop-blur-xl border ${activeCategory === cat
                    ? 'bg-gradient-to-br from-[#2D1B13]/50 to-[#2D1B13]/35 text-[#F5EFE6] border-white/40 shadow-[0_8px_32px_0_rgba(45,27,19,0.12),inset_0_1px_0_0_rgba(255,255,255,0.3)]'
                    : 'bg-gradient-to-br from-white/30 via-white/20 to-white/10 text-[#2D1B13]/60 hover:text-[#2D1B13] border-white/25 hover:from-white/40 hover:via-white/30 hover:to-white/20'
                  }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Search & Sort */}
          <div className="flex items-center gap-3 w-full lg:w-auto">
            <div className="relative flex-1 lg:flex-none">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-[#2D1B13]/40" size={16} />
              <input
                type="text"
                placeholder="Search..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="bg-gradient-to-br from-white/35 via-white/25 to-white/15 backdrop-blur-xl border border-white/40 rounded-full py-2.5 pl-10 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-white/50 transition-all text-[#2D1B13] placeholder-[#2D1B13]/40 shadow-[0_8px_32px_0_rgba(245,239,230,0.1)] w-full lg:w-64"
              />
            </div>

            {/* Sort Dropdown */}
            <div className="relative" ref={sortDropdownRef}>
              <button
                onClick={() => setSortDropdownOpen(!sortDropdownOpen)}
                className={`p-2.5 rounded-full shadow-sm transition-all backdrop-blur-xl border relative overflow-hidden ${sortDropdownOpen || sortBy !== 'none'
                    ? 'text-[#2D1B13] bg-gradient-to-br from-white/40 via-white/30 to-white/20 border-white/30 shadow-[0_8px_32px_0_rgba(45,27,19,0.12),inset_0_1px_0_0_rgba(255,255,255,0.3)]'
                    : 'text-[#2D1B13]/60 hover:text-[#2D1B13] bg-gradient-to-br from-white/30 via-white/20 to-white/10 border-white/25 hover:from-white/40 hover:via-white/30 hover:to-white/20'
                  }`}
              >
                <SlidersHorizontal size={18} />
              </button>

              <AnimatePresence>
                {sortDropdownOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -10, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -10, scale: 0.95 }}
                    transition={{ duration: 0.2 }}
                    className="absolute right-0 mt-2 w-56 bg-gradient-to-br from-white/50 via-white/40 to-white/30 backdrop-blur-2xl border border-white/40 rounded-2xl shadow-[0_16px_40px_rgba(45,27,19,0.15),inset_0_1px_0_0_rgba(255,255,255,0.4)] overflow-hidden z-50"
                  >
                    <div className="p-2">
                      <SortOption
                        label="Default"
                        value="none"
                        currentSort={sortBy}
                        onClick={() => {
                          setSortBy('none');
                          setSortDropdownOpen(false);
                        }}
                      />
                      <SortOption
                        label="Price: Low to High"
                        value="price-low"
                        currentSort={sortBy}
                        onClick={() => {
                          setSortBy('price-low');
                          setSortDropdownOpen(false);
                        }}
                      />
                      <SortOption
                        label="Price: High to Low"
                        value="price-high"
                        currentSort={sortBy}
                        onClick={() => {
                          setSortBy('price-high');
                          setSortDropdownOpen(false);
                        }}
                      />
                      <SortOption
                        label="Name: A to Z"
                        value="name-asc"
                        currentSort={sortBy}
                        onClick={() => {
                          setSortBy('name-asc');
                          setSortDropdownOpen(false);
                        }}
                      />
                      <SortOption
                        label="Name: Z to A"
                        value="name-desc"
                        currentSort={sortBy}
                        onClick={() => {
                          setSortBy('name-desc');
                          setSortDropdownOpen(false);
                        }}
                      />
                      <SortOption
                        label="Most Popular"
                        value="popular"
                        currentSort={sortBy}
                        onClick={() => {
                          setSortBy('popular');
                          setSortDropdownOpen(false);
                        }}
                      />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* MENU GRID */}
        <div className="mt-3 grid grid-cols-1 gap-x-6 gap-y-14 sm:grid-cols-2 lg:grid-cols-3 lg:gap-y-16">
          <AnimatePresence mode="popLayout">
            {gridItems.map((item, i) => {
              const availability = getProductAvailability(item.id);
              const isOutOfStock = availability.isOutOfStock;

              return (
                <motion.div
                  key={item.id}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{
                    duration: 0.3,
                    delay: i * 0.03
                  }}
                  className={`relative flex flex-col items-center pt-10 transition-all duration-500 hover:-translate-y-1 sm:pt-11 ${isOutOfStock ? 'opacity-70' : ''
                    }`}
                >
                  {/* PRODUCT IMAGE — floating with dramatic shadows */}
                  <div className="absolute left-1/2 -top-12 z-20 h-48 w-48 -translate-x-1/2 sm:h-56 sm:w-56 group-hover:scale-105 transition-transform duration-500">
                    <div className="relative h-full w-full">
                      {/* Circular soft shadows beneath product image for subtle lift */}
                      <div className="absolute left-1/2 top-3/4 w-36 h-20 -translate-x-1/2 rounded-full blur-lg bg-[#2D1B13]/10" />
                      <div className="absolute left-1/2 top-3/4 w-44 h-24 -translate-x-1/2 rounded-full blur-md bg-[#D4BCA8]/8" />
                      {renderProductLayer(item)}
                    </div>
                  </div>

                  {/* CARD BODY — 3 fixed zones: heading, content, footer */}
                  <div className="group relative flex w-full min-h-[380px] flex-col rounded-[1.6rem] border border-white/70 bg-white/60 px-4 pb-4 pt-[7.4rem] shadow-[0_14px_30px_rgba(77,14,19,0.08)] backdrop-blur-xl transition-all duration-500 hover:shadow-[0_18px_36px_rgba(77,14,19,0.12)] sm:min-h-[400px] sm:px-5 sm:pb-4.5 sm:pt-[8.2rem]">
                    {isOutOfStock && (
                      <div className="absolute right-4 top-4 rounded-full bg-red-600 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-white shadow-md">
                        Out of stock
                      </div>
                    )}

                    {/* Zone 1: Title + Meta */}
                    <div className="mb-1.5 text-center pt-3">
                      <h3 style={{ fontFamily: F_PRODUCT, fontWeight: 600, fontSize: 'clamp(1rem, 2.5vw, 1.22rem)', lineHeight: 1.3 }} className="text-[#2D1B13] break-words">
                        {item.displayName}
                      </h3>
                      <p style={{ fontFamily: F_BODY, fontWeight: 600, fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase' }} className="mt-1 text-[#2D1B13]/45">
                        {item.displayCategory}
                      </p>
                    </div>

                    {/* Zone 2: Description */}
                    <div className="flex-shrink-0 min-h-[84px]">
                      <ExpandableDescription
                        id={item.id}
                        text={item.description}
                        fallback="No description."
                        clampLines={2}
                        wrapperClassName="min-h-[5rem]"
                        paragraphClassName="text-justify"
                        textClassName="text-[#2D1B13]/62 sm:text-[0.83rem]"
                        buttonClassName="text-[#2D1B13]/70 hover:text-[#2D1B13]"
                        fadeClassName=""
                      />
                    </div>

                    {/* Zone 3: Footer */}
                    <div className="mt-auto border-t border-[#D4BCA8]/45 pt-3.5">
                      <div className="mb-2.5 flex items-center justify-between gap-3">
                        <span style={{ fontFamily: F_DISPLAY, fontWeight: 700, fontSize: 'clamp(1.1rem, 3vw, 1.34rem)' }} className="whitespace-nowrap text-[#2D1B13] sm:text-[1.34rem]">
                          ₱ {item.price}
                        </span>
                        {/* +/- QUANTITY BUTTONS */}
                        <div className="flex items-center gap-2 rounded-full border border-[#D4BCA8]/60 bg-white/45 px-2 py-1.5 backdrop-blur-md">
                          <button
                            onClick={() => handleDecrease(item)}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#D4BCA8]/65 bg-white/75 text-[#2D1B13] transition-colors hover:bg-white"
                            aria-label={`Decrease ${item.displayName}`}
                          >
                            <Minus size={15} />
                          </button>
                          <span className="min-w-[1.5ch] text-center text-base font-bold text-[#2D1B13]">
                            {getItemQuantity(item.id)}
                          </span>
                          <button
                            onClick={() => handleAdd(item)}
                            disabled={isOutOfStock}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#2D1B13]/70 bg-[#2D1B13] text-white transition-colors hover:bg-[#3a0a0e] disabled:cursor-not-allowed disabled:opacity-40"
                            aria-label={`Increase ${item.displayName}`}
                          >
                            <Plus size={15} />
                          </button>
                        </div>
                      </div>

                      <div className="mt-1.5 flex h-6 items-center justify-center">
                        {item.displayCategory === 'Beverage' ? (
                          <button
                            onClick={() => setCustomizingProduct(item)}
                            disabled={isOutOfStock}
                            className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#2D1B13]/70 transition-colors hover:text-[#2D1B13] disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Sparkles size={12} />
                            <span>Customize</span>
                          </button>
                        ) : (
                          <span className="select-none text-[11px] opacity-0">Customize</span>
                        )}
                      </div>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>

          {filteredItems.length === 0 && (
            <div className="col-span-full py-20 flex flex-col items-center justify-center text-[#2D1B13]/40">
              <Search size={48} className="mb-4 opacity-50" strokeWidth={1} />
              <p style={{ fontFamily: F_BODY, fontStyle: 'italic', fontSize: '1.25rem' }} className="text-[#2D1B13]/40">
                No items found in this category
              </p>
            </div>
          )}
        </div>

        <DrinkCustomizationModal
          open={Boolean(customizingProduct)}
          product={customizingProduct}
          onClose={() => setCustomizingProduct(null)}
          onSave={(customization) => {
            if (!customizingProduct) return;
            handleCustomAdd(customizingProduct, customization);
            setCustomizingProduct(null);
          }}
          confirmLabel="Add to cart"
        />
      </div>
      <Footer />
    </div>
  );
}
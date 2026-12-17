import { Palette, Scissors, Sprout, Monitor, Music, Home, Shirt, Apple, Briefcase, BookOpen, Lightbulb, Star, Package, PenTool, Cpu, Camera, Box, Flame, Trees, Gem, Sparkles, Droplets, Circle, Leaf, Milk, Wheat, Flower2, Layers, Globe, LayoutGrid as Layout, FileText, Pen, Video, Mic, Headphones, Armchair, Frame, Lamp, ShoppingBag, Footprints, Car as Jar, Cookie, Wrench, BarChart2, Code, Truck, GraduationCap, Users, MessageCircle, Handshake, Rocket, Heart, Gift, Hammer, Brush } from 'lucide-react';
import { useRouter } from '../lib/router';
import type { Category } from '../lib/types';
import { hungarianCategoryLabel } from '../lib/categoryLabels';

const iconMap: Record<string, React.ComponentType<{ className?: string }>> = {
  Palette, Scissors, Sprout, Monitor, Music, Home, Shirt,
  Apple, Briefcase, BookOpen, Lightbulb, Star, Package,
  PenTool, Cpu, Camera, Box, Flame, Trees, Gem, Sparkles,
  Droplets, Circle, Leaf, Milk, Wheat, Flower2, Layers, Globe,
  Layout, FileText, Pen, Video, Mic, Headphones, Armchair,
  Frame, Lamp, ShoppingBag, Footprints, Jar, Cookie, Wrench,
  BarChart2, Code, Truck, GraduationCap, Users, MessageCircle,
  Handshake, Rocket, Heart, Gift, Hammer, Brush,
};

export default function CategoryCard({ category }: { category: Category }) {
  const { navigate } = useRouter();
  const Icon = iconMap[category.icon] || Package;

  return (
    <button
      type="button"
      onClick={() => navigate(`/search?category=${encodeURIComponent(category.slug)}`)}
      className="group flex min-h-[44px] min-w-0 flex-col items-center gap-3 p-5 piac-glass-panel rounded-3xl transition-all duration-300 hover:scale-[1.03] hover:border-[#7a1f2b]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
    >
      <div className="w-12 h-12 shrink-0 rounded-2xl bg-[#f3e7cf] flex items-center justify-center group-hover:bg-[#e9dcc3] transition-colors border border-[#e3d5bd]">
        <span aria-hidden="true"><Icon className="w-6 h-6 text-[#7a1f2b]" /></span>
      </div>
      <span className="max-w-full text-sm font-medium text-[#4a4239] group-hover:text-[#7a1f2b] transition-colors text-center leading-tight [overflow-wrap:anywhere]">
        {hungarianCategoryLabel(category.name)}
      </span>
    </button>
  );
}

import { lazy, Suspense } from "react"; 
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { CartProvider } from "@/context/CartContext";
import Layout from "./components/layout/Layout";

// Keep static imports only for core layout and fallback
import NotFound from "./pages/NotFound";
import { AuthProvider } from "./context/AuthContext";
import { ProductProvider } from "./context/ProductContext";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60 * 1000,
      gcTime: 5 * 60 * 1000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

// Lazy load all route pages for smaller initial bundle
const Home = lazy(() => import("./pages/Home"));
const Products = lazy(() => import("./pages/Products"));
const AccessoriesPage = lazy(() => import("./pages/AccessoriesPage"));
const AccessoriesDetailPage = lazy(() => import("./pages/AccessoriesDetailPage"));
const About = lazy(() => import("./pages/About"));
const Contact = lazy(() => import("./pages/Contact"));
const Cart = lazy(() => import("./pages/Cart"));
const OrderConfirmation = lazy(() => import("./pages/OrderConfirmation"));
const MyOrders = lazy(() => import("./components/layout/MyOrders"));
const AdminLogin = lazy(() => import("./pages/AdminLogin"));
const Admin = lazy(() => import("./pages/Admin"));


// Loading component for the fallback
const LoadingFallback = () => (
  <div className="flex flex-col justify-center items-center w-full h-screen gap-4">
    <div 
      className="w-12 h-12 rounded-full animate-spin
                  border-4 border-solid border-primary border-t-transparent"
    ></div>
    <p className="text-primary font-semibold">Loading...</p>
  </div>
);


const App = () => (
  <HelmetProvider>
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
    <ProductProvider>
    <CartProvider>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <Routes>
            <Route
              path="/admin"
              element={
                <Suspense fallback={<LoadingFallback />}>
                  <AdminLogin />
                </Suspense>
              }
            />
            
            {/* Wrapped the lazy-loaded Admin component in Suspense */}
            <Route
              path="/admin/dashboard"
              element={
                <Suspense fallback={<LoadingFallback />}>
                  <Admin />
                </Suspense>
              }
            />

            <Route
              path="*"
              element={
                <Layout>
                  {/* Wrapped all user-facing routes in a single Suspense */}
                  <Suspense fallback={<LoadingFallback />}>
                    <Routes>
                      <Route path="/" element={<Home />} />
                      <Route path="/products" element={<Products />} />
                      <Route path="/accessories" element={<AccessoriesPage />} />
                      <Route path="/accessories/:id" element={<AccessoriesDetailPage />} />
                      <Route path="/about" element={<About />} />
                      <Route path="/contact" element={<Contact />} />
                      <Route path="/cart" element={<Cart />} />
                      <Route path="/order-success" element={<OrderConfirmation />} />
                      <Route path="/my-orders" element={<MyOrders />} />
                      <Route path="*" element={<NotFound />} />
                    </Routes>
                  </Suspense>
                </Layout>
              }
            />
          </Routes>
        </BrowserRouter>
      </TooltipProvider>
    </CartProvider>
    </ProductProvider>
    </AuthProvider>
  </QueryClientProvider>
  </HelmetProvider>
);

export default App;
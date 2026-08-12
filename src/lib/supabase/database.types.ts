export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          user_id: string;
          role: "gm" | "viewer";
          display_name: string | null;
          created_at: string;
        };
        Insert: {
          user_id: string;
          role?: "gm" | "viewer";
          display_name?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["profiles"]["Insert"]>;
      };
      categorias: {
        Row: {
          id: string;
          nombre: string;
          orden: number;
          highlight: boolean | null;
        };
        Insert: {
          id: string;
          nombre: string;
          orden?: number;
          highlight?: boolean | null;
        };
        Update: Partial<Database["public"]["Tables"]["categorias"]["Insert"]>;
      };
      items: {
        Row: {
          id: string;
          categoria: string;
          titulo: string;
          descripcion: string | null;
          imagen_url: string | null;
          precio: number;
          disponible: boolean;
          orden: number;
          destacado: boolean;
          nuevo: boolean;
          slug: string | null;
          alt_text: string | null;
          media_id: string | null;
          updated_at: string;
        };
        Insert: {
          id: string;
          categoria: string;
          titulo: string;
          precio: number;
          descripcion?: string | null;
          imagen_url?: string | null;
          disponible?: boolean;
          orden?: number;
          destacado?: boolean;
          nuevo?: boolean;
          slug?: string | null;
          alt_text?: string | null;
          media_id?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["items"]["Insert"]>;
      };
      pedidos: {
        Row: {
          id: string;
          codigo: string;
          items_json: Json;
          total_estimado: number;
          total_bs: number | null;
          tasa_usd_ves: number | null;
          nombre_cliente: string | null;
          telefono: string | null;
          notas: string | null;
          tipo: string | null;
          direccion: string | null;
          estado: string;
          comprobante_url: string | null;
          comprobante_at: string | null;
          pago_referencia: string | null;
          motivo: string | null;
          created_at: string;
        };
        Insert: {
          items_json: Json;
          total_estimado: number;
          total_bs?: number | null;
          tasa_usd_ves?: number | null;
          codigo: string;
          nombre_cliente?: string | null;
          telefono?: string | null;
          notas?: string | null;
          tipo?: string | null;
          direccion?: string | null;
          estado?: string;
          comprobante_url?: string | null;
          comprobante_at?: string | null;
          pago_referencia?: string | null;
          motivo?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["pedidos"]["Insert"]>;
      };
      exchange_rates: {
        Row: {
          id: string;
          moneda: string;
          tasa: number;
          fecha: string;
          fuente: string;
          created_at: string;
        };
        Insert: {
          moneda?: string;
          tasa: number;
          fecha: string;
          fuente?: string;
        };
        Update: Partial<Database["public"]["Tables"]["exchange_rates"]["Insert"]>;
      };
      site_content: {
        Row: {
          id: string;
          section_key: string;
          field_key: string;
          value_text: string | null;
          value_image_url: string | null;
          updated_at: string;
        };
        Insert: {
          section_key: string;
          field_key: string;
          value_text?: string | null;
          value_image_url?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["site_content"]["Insert"]>;
      };
      media_assets: {
        Row: {
          id: string;
          path: string;
          public_url: string;
          kind: "image" | "video";
          alt: string | null;
          width: number | null;
          height: number | null;
          bytes: number | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          path: string;
          public_url: string;
          kind: "image" | "video";
          alt?: string | null;
          width?: number | null;
          height?: number | null;
          bytes?: number | null;
          created_by?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["media_assets"]["Insert"]>;
      };
      promotions: {
        Row: {
          id: string;
          titulo: string;
          copy: string | null;
          imagen_url: string | null;
          media_id: string | null;
          descuento_pct: number | null;
          banner: boolean;
          activo: boolean;
          starts_at: string | null;
          ends_at: string | null;
          orden: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          titulo: string;
          copy?: string | null;
          imagen_url?: string | null;
          media_id?: string | null;
          descuento_pct?: number | null;
          banner?: boolean;
          activo?: boolean;
          starts_at?: string | null;
          ends_at?: string | null;
          orden?: number;
        };
        Update: Partial<Database["public"]["Tables"]["promotions"]["Insert"]>;
      };
      resenas: {
        Row: {
          id: string;
          autor: string;
          texto: string;
          estrellas: number;
          destacado: boolean;
          activo: boolean;
          creado_por: string | null;
          created_at: string;
        };
        Insert: {
          autor: string;
          texto: string;
          estrellas?: number;
          destacado?: boolean;
          activo?: boolean;
          creado_por?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["resenas"]["Insert"]>;
      };
    };
  };
};

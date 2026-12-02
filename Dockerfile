FROM postgis/postgis:18-3.7

COPY --from=apache/age:release_PG18_1.8.0 \
    /usr/lib/postgresql/18/lib/age.so \
    /usr/lib/postgresql/18/lib/

COPY --from=apache/age:release_PG18_1.8.0 \
    /usr/share/postgresql/18/extension/age* \
    /usr/share/postgresql/18/extension/

CMD ["postgres", "-c", "shared_preload_libraries=age"]
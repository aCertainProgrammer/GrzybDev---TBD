run:
	make -C scraper
	make -C server setup
	make -C server routing
	make -C server

frontend:
	make -C frontend

